import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Desk, Entry, Kept, Place, Point, Tally } from '../types'
import { byProject, countText, dayOf, dayText, doneOf, eveningText, filesText, isSessionId, LOOSE_DAYS, looseOf, markdownOf, markOf, minuteOf, record, settle, shiftDay, spotOf, tick, timeText } from './book'
import type { Turn } from './book'
import { fileName, foreignTitle, isFollowUp, MAX_POINT, MAX_POINTS, MAX_TITLE, openPoints, outcomeOf, projectName, promptLine, sourceOf, tellsAllOpen, traceOf } from './extract'
import type { Source, Trace } from './extract'
import { figure, shellOf } from './figure'
import { change, claimEvening, entriesOf, keepSummary, pages, prune, readSummary } from './files'
import { ALT, COPY_FAILED, KEEPER, LABELS } from './look'
import { madeWay } from './order'
import { favoriteOf, readFavorite } from './shared'
import { summarize } from './summary'
import { clean, hashOf, scrub } from './text'
import { findProject } from './where'

const PANE = 'logbuch'
const NO_TALLY: Tally = { prompt: '', source: '', files: [], folders: [], commits: [], hasWorked: false }
const EMPTY_DESK: Desk = { view: 'tag', day: '', today: '', days: [], entries: [], loose: [], summary: null, isWriting: false, note: '', here: '' }
const tally = atom({ plugin: 'logbuch', key: 'tally' } as const, NO_TALLY, { shape: 'tally-2' })
const desk = atom({ plugin: 'logbuch', key: 'desk' } as const, EMPTY_DESK, { shape: 'desk-2' })
const evening = atom({ plugin: 'logbuch', key: 'evening' } as const, null, { shape: 'evening-1' })
const title = atom({ plugin: 'logbuch', key: 'title' } as const, '')
const shared = atom({ plugin: 'logbuch', key: 'favorite' } as const, '')

/** One turn after the other goes into the book. */
let writing: Promise<unknown> = Promise.resolve()
/** The evening this session has already asked for, so it asks the disk once. */
let askedFor = ''
let isSumming = false

/** Prompts on their way to a turn, with where they came from. `isOver`: sent while a turn was running. */
let sent: { text: string; kind: string; isOver: boolean }[] = []
/** The main turn that runs now, and the newest one there was. */
let running = ''
let newest = ''
type Asked = { prompt: string; source: Source; place?: { day: string; entry: string } }
/** What the newest turns were asked for and where they stand in the book, for agents that go on after them. */
const asked = new Map<string, Asked>()
/** The turn each agent was started in, and what an agent did after that turn had ended. */
const owners = new Map<string, string>()
const late = new Map<string, Tally>()
/** Where such work was last written down: the turn that reports it belongs there too. */
let landed: Asked['place']

/** Finds the submission a turn began with: the same words, else the one that came while nothing ran. */
function kindOf(text: string): string | undefined {
  const same = sent.findLastIndex(s => s.text.trim() === text.trim())
  const found = sent[same >= 0 ? same : sent.findLastIndex(s => !s.isOver)] ?? sent.findLast(s => s.text.trim() !== '' && text.includes(s.text))
  sent = sent.filter(s => s !== found && s.isOver)
  return found?.kind
}
function forget(): void {
  sent = []
  running = newest = ''
  landed = undefined
  for (const map of [asked, owners, late]) map.clear()
}
const withTrace = (t: Tally, trace: Trace): Tally => ({
  ...t, hasWorked: t.hasWorked || trace.hasWorked,
  files: trace.file && !t.files.includes(trace.file) ? [...t.files, trace.file].slice(0, 40) : t.files,
  folders: [...new Set([...t.folders, ...(trace.folders ?? [])])].slice(-20),
  commits: [...new Set([...t.commits, ...trace.commits])].slice(-20),
})

const wordsOf = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 160)

function minutesOffset(zone: string): number | undefined {
  const m = /^([+-])(\d\d)(\d\d)/.exec(zone.trim())
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : undefined
}
/** Now, and the same moment on the person's wall clock. Asked anew each time: a session can outlive a clock change. */
async function timeOf($: EngineInterface): Promise<{ now: number; local: number; day: string }> {
  const now = await $.clock.now()
  const told = await $.process.run(['date', '+%z'], { timeoutMs: 3000 }).then(out => minutesOffset(out.stdout), () => undefined)
  const local = now + (told ?? -new Date(now).getTimezoneOffset()) * 60_000
  return { now, local, day: dayOf(local) }
}

/** The text without anything Claude Code's own search takes for a credential. Where it cannot tell, nothing is kept. */
async function keepable($: EngineInterface, text: string, max: number): Promise<string> {
  if (!text) return ''
  const safe = await $.session.redact(scrub(text)).catch(() => '')
  return clean(safe.replace(/\[REDACTED[^\]]*\]/gi, '[entfernt]'), max)
}
async function keepables($: EngineInterface, texts: readonly string[], max: number): Promise<string[]> {
  return (await Promise.all(texts.map(t => keepable($, t, max)))).filter(Boolean)
}

/** Puts one finished turn into the book, or what an agent did after its turn, and says where it stands. */
async function write($: EngineInterface, did: Tally, answer: string, into: Asked['place'], isLate = false): Promise<Asked['place']> {
  // A claude that another session's shell started is a tool of that session, whose own turn tells of it.
  if (await $.env.get('CLAUDE_CODE_CHILD_SESSION').catch(() => undefined)) return undefined
  const [session, root, name, { now, local, day }] = await Promise.all([$.session.id(), $.session.root().catch(() => $.session.cwd()), read($, title), timeOf($)])
  if (!isSessionId(session)) return undefined
  const where = await findProject($, root, did)
  const [prompt, outcome, files, commits, points] = await Promise.all([
    keepable($, did.prompt, MAX_TITLE), keepable($, outcomeOf(answer), MAX_POINT), keepables($, did.files.map(f => fileName(f, where.folder)), 200), keepables($, did.commits, 120),
    Promise.all(openPoints(answer).map(async (p): Promise<Point> => {
      const text = await keepable($, p.text, MAX_POINT)
      return { ...p, text, id: hashOf(text.toLowerCase()) }
    })),
  ])
  // A list cut at its longest, or with a point that could not be kept, does not say that the rest is done.
  const tellsAll = tellsAllOpen(answer) && points.every(p => p.text) && points.filter(p => p.kind === 'punkt').length < MAX_POINTS
  const turn: Turn = {
    project: projectName(where.folder), isVague: where.isVague, source: did.source, tellsAll, ...(into?.day === day ? { into: into.entry } : {}), prompt, name: await keepable($, name, MAX_TITLE), minute: minuteOf(local), at: now, outcome, files, commits, open: points.filter(p => p.text), hasWorked: did.hasWorked, isLate,
  }
  const isOwn = prompt !== '' && !isLate && (did.source === '' || did.source === 'selbst')
  // Work that goes past midnight: the page of yesterday gets its questions settled, and its task lends its name.
  const eve = shiftDay(day, -1)
  const own = (await pages($)).filter(p => p.session === session)
  let isFirst = own.some(p => p.day === eve)
  // A turn from elsewhere may have opened today's page before the person went on.
  if (isFirst && own.some(p => p.day === day)) await change($, day, session, entries => void (isFirst = spotOf(entries, did.source) < 0)).catch(() => undefined)
  if (isFirst) {
    let last: Entry | undefined
    await change($, eve, session, entries => {
      last = entries[spotOf(entries, did.source)]
      return isOwn ? settle(entries) : undefined
    }).catch(() => undefined)
    if (last && isFollowUp(prompt) && did.source !== 'fremd') {
      turn.name ||= last.title
      if (where.isVague) turn.project = last.project
    }
  }
  let entry: string | undefined
  await change($, day, session, entries => {
    const next = record(entries, turn, isOwn)
    entry = turn.hasWorked ? next.findLast(e => e.at === now)?.id : undefined
    return next
  })
  return entry ? { day, entry } : undefined
}

async function isPaneOpen($: EngineInterface): Promise<boolean> {
  return (await $.ui.panes().catch(() => [])).some(p => p.id === PANE && p.isPlaced)
}

/** Reads what a view shows. The day view keeps to days with entries, and today. */
async function load($: EngineInterface, view: Desk['view'], wanted = '', note = ''): Promise<Desk> {
  const [{ day: today }, root] = await Promise.all([timeOf($), $.session.root().catch(() => $.session.cwd()).catch(() => '')])
  const day = wanted || today
  const [all, recent, kept] = await Promise.all([pages($), entriesOf($, { from: shiftDay(today, 1 - LOOSE_DAYS), to: today }), readSummary($, day)])
  const entries = day > shiftDay(today, -LOOSE_DAYS) && day <= today ? recent.filter(e => e.day === day) : await entriesOf($, { from: day, to: day })
  const next: Desk = {
    view, day, today, days: [...new Set([...all.map(p => p.day), today])].sort(), entries, loose: looseOf(recent),
    summary: kept ? { text: kept.text, isOld: kept.mark !== markOf(entries) } : null, isWriting: isSumming, note, here: projectName(root),
  }
  await update($, desk, () => next)
  return next
}

const countsOf = (entries: readonly Kept[]) => ({ done: doneOf(entries), open: looseOf(entries).length })

/** Brings the row up to date while it stands; one that was closed meanwhile stays closed. */
async function refreshEvening($: EngineInterface): Promise<void> {
  const row = await read($, evening)
  if (!row) return
  const counts = countsOf(await entriesOf($, { from: row.day, to: row.day }))
  await update($, evening, r => (r?.day === row.day ? { ...r, ...counts } : r))
}

/** Once a day, after an answer in the evening, one session says how the day went. */
async function considerEvening($: EngineInterface, from: number): Promise<void> {
  const { now, local, day } = await timeOf($)
  if (minuteOf(local) < from || askedFor === day) return
  // Without a screen the evening is left to a session that has one.
  if (!(await $.session.surfaces().catch(() => [])).length) return
  const entries = await entriesOf($, { from: day, to: day })
  if (!doneOf(entries)) return
  askedFor = day
  if (!(await claimEvening($, day))) return
  const until = now + 86_400_000 - (local % 86_400_000)
  await update($, evening, () => ({ day, until, ...countsOf(entries) }))
  // «Heute» is no longer true after midnight.
  $.clock.after(until - now, () => void update($, evening, r => (r?.day === day ? null : r)).catch(() => undefined))
}

async function show($: EngineInterface, view: Desk['view'], day = ''): Promise<{ isPlaced: boolean; desk: Desk }> {
  const loaded = await load($, view, day)
  const hasScreen = (await $.session.surfaces().catch(() => [])).length > 0
  const placed = hasScreen ? await $.ui.open({ id: PANE, title: 'Logbuch' }).catch(() => undefined) : undefined
  return { isPlaced: placed?.isPlaced === true, desk: loaded }
}

/** Ticks a point off, or opens it again, in every entry that names it. */
async function mark($: EngineInterface, places: readonly Place[], point: string, isDone: boolean): Promise<void> {
  try {
    let isFound = false
    for (const p of places) isFound = (await change($, p.day, p.session, entries => tick(entries, p.entry, point, isDone))) || isFound
    const now = await read($, desk)
    if (!isFound) return void (await load($, now.view, now.day, 'Dieser Punkt steht nicht mehr im Logbuch.'))
    // The point stays where it is on show, so a slip can be taken back.
    const isAmong = (day: string, session: string, entry: string) => places.some(p => p.day === day && p.session === session && p.entry === entry)
    await update($, desk, d => ({
      ...d, note: '',
      entries: d.entries.map(e => (isAmong(e.day, e.session, e.id) ? { ...e, open: e.open.map(p => (p.id === point ? { ...p, isDone } : p)) } : e)),
      loose: d.loose.map(l => (l.id === point && l.places.some(p => isAmong(p.day, p.session, p.entry)) ? { ...l, isDone } : l)),
    }))
    await refreshEvening($).catch(() => undefined)
  } catch (error) {
    await update($, desk, d => ({ ...d, note: wordsOf(error) }))
  }
}

/** Puts a point into the input box, to be read and sent by the person. */
async function goOn($: EngineInterface, text: string): Promise<void> {
  const put = await $.prompt.fill({ text, mode: 'insert' }).catch(() => ({ isFilled: false }))
  if (!put.isFilled) $.ui.toast('Das Eingabefeld ist gerade nicht erreichbar.')
}

/** The one call of the model, and only where the day has changed since the last one. */
async function sum($: EngineInterface, day: string): Promise<void> {
  if (isSumming) return
  isSumming = true
  let note = ''
  try {
    const entries = await entriesOf($, { from: day, to: day })
    const mark_ = markOf(entries)
    if (!entries.length || (await readSummary($, day))?.mark === mark_) return
    await update($, desk, d => ({ ...d, isWriting: true, note: '' }))
    const text = await summarize($, day, entries)
    if (text) await keepSummary($, day, mark_, text)
    else note = 'Die Zusammenfassung hat nicht geklappt. Versuch es später nochmals.'
  } catch (error) {
    note = wordsOf(error)
  } finally {
    isSumming = false
    // Somebody may have paged on meanwhile.
    const now = await read($, desk)
    await load($, now.view, now.day, note).catch(() => update($, desk, d => ({ ...d, isWriting: false, note })))
  }
}

const listOf = (d: Desk) => (d.view === 'offen'
  ? d.loose.length ? d.loose.map(l => `- ${l.project}: ${l.text}`).join('\n') : 'Es ist nichts offen.'
  : d.entries.length ? markdownOf(d.day, d.entries) : 'Heute steht noch nichts im Logbuch.')

export const register: Register = (on, options) => {
  const hasRow = options.abendzeile !== 'aus'
  const from = (Number.parseInt(String(options.abend ?? '18:00'), 10) || 18) * 60
  const moves = options.bewegung !== 'aus'
  const outfitOf = (code: string) => favoriteOf(options.lieblingskrabbe, code)?.outfit ?? KEEPER

  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'logbuch', description: 'Zeigt, was heute in allen Projekten erledigt wurde und was offen ist. /logbuch offen zeigt nur das Offene' })
    void readFavorite($).then(code => update($, shared, () => code)).catch(() => undefined)
    void timeOf($).then(({ day }) => prune($, day)).catch(() => undefined)
    return next(e)
  })
  // Of these two events only the session's title is read.
  on('classic.SessionStart', async ($, e, next) => {
    const name = clean(e.session_title, MAX_TITLE)
    if (name) await update($, title, () => name).catch(() => undefined)
    return next(e)
  }).catch(($, e, next) => next(e))
  on('classic.UserPromptSubmit', async ($, e, next) => {
    const name = clean(e.session_title, MAX_TITLE)
    if (name) await update($, title, () => name).catch(() => undefined)
    return next(e)
    // A title must never hold back a prompt.
  }).catch(($, e, next) => next(e))

  // Only where a prompt came from is noted here: before `next`, which answers after the turn has started.
  on('prompt.submit', async ($, e, next) => {
    const one = { text: e.text, kind: e.origin?.kind ?? '', isOver: e.turnId !== undefined }
    // Told inside the running turn, the end of an agent gets no turn of its own.
    if (one.kind === 'task-notification' && one.isOver) writing = writing.then(() => { landed = undefined })
    sent = [...sent, one].slice(-20)
    const entered = await next(e)
    if (entered.drop !== undefined) sent = sent.filter(s => s !== one)
    return entered
  }).catch(($, e, next) => next(e))
  on('turn.start', async ($, e, next) => {
    if (e.agentId) {
      if (running) owners.set(e.agentId, running)
    } else {
      const source = sourceOf(kindOf(e.text), e.text)
      const prompt = source === 'fremd' ? foreignTitle(e.text) : source === 'folge' ? '' : promptLine(e.text)
      running = newest = e.turnId
      asked.set(e.turnId, { prompt, source })
      if (asked.size > 50) asked.delete(asked.keys().next().value as string)
      // Work of a turn that was broken off goes with the next answer, under its own prompt. The person's words go before others.
      await update($, tally, t => (t.hasWorked && (t.source === 'fremd' ? source === 'fremd' || source === 'folge' : t.prompt) ? t : { ...t, prompt, source })).catch(() => undefined)
      void refreshEvening($).catch(() => undefined)
      void readFavorite($).then(code => update($, shared, () => code)).catch(() => undefined)
    }
    return next(e)
  })
  // Listens only, sub-agents included: what a call was and whether it worked.
  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny === undefined && !ran.isError) {
      const { stdout } = (typeof ran.result === 'object' && ran.result !== null ? ran.result : {}) as { stdout?: unknown }
      const trace = traceOf(String(e.tool), e as unknown as Record<string, unknown>, `${typeof stdout === 'string' ? stdout : ''}\n${ran.text ?? ''}`)
      if (trace.hasWorked || trace.folders) {
        // An agent can go on after the turn that started it; its work belongs to that turn, not to the next one.
        const owner = e.agentId ? owners.get(e.agentId) ?? (running || newest) : ''
        const by = owner && owner !== running ? asked.get(owner) : undefined
        if (e.agentId && by) {
          owners.set(e.agentId, owner)
          late.set(e.agentId, withTrace(late.get(e.agentId) ?? { ...NO_TALLY, prompt: by.prompt, source: by.source }, trace))
        } else await update($, tally, t => withTrace(t, trace)).catch(() => undefined)
      }
    }
    return ran
    // Keeping a book must never stand in the way of a tool.
  }).catch(($, e, next) => next(e))
  on('turn.complete', async ($, e, next) => {
    const did = e.agentId ? late.get(e.agentId) : e.reason === 'answer' ? await read($, tally).catch(() => NO_TALLY) : undefined
    const turn = e.agentId ? owners.get(e.agentId) : e.turnId
    const by = turn ? asked.get(turn) : undefined
    if (e.agentId) {
      late.delete(e.agentId)
      owners.delete(e.agentId)
    } else if (running === e.turnId) running = ''
    if (did && (!e.agentId || did.hasWorked)) {
      if (!e.agentId) await update($, tally, () => NO_TALLY).catch(() => undefined)
      writing = writing.then(async () => {
        const isReport = !e.agentId && did.source === 'folge' && landed !== undefined
        const place = await write($, isReport ? { ...did, hasWorked: true } : did, e.agentId ? '' : e.answer, e.agentId ? by?.place : isReport ? landed : undefined, e.agentId !== undefined)
          .catch(error => void $.ui.log(`Logbuch: Eintrag nicht geschrieben. ${wordsOf(error)}`, { to: 'debug' }))
        if (by && place) by.place = place
        if (e.agentId) landed = place ?? undefined
        else if (isReport) landed = undefined
        await refreshEvening($).catch(() => undefined)
        // The one row of the evening belongs where the person is working.
        if (hasRow && !e.agentId && (!by || by.source === '' || by.source === 'selbst')) await considerEvening($, from)
        const d = await read($, desk)
        if (d.day && (await isPaneOpen($))) await load($, d.view, d.day === d.today ? '' : d.day)
      }).catch(() => undefined)
    }
    return next(e)
  })
  on('session.end', async ($, e, next) => {
    // After a /clear the process goes on with another conversation.
    forget()
    await update($, tally, () => NO_TALLY).catch(() => undefined)
    await update($, title, () => '').catch(() => undefined)
    return next(e)
  })

  on('command.run', { command: 'logbuch' }, async ($, e) => {
    const word = (e.args ?? '').trim().toLowerCase()
    const { isPlaced, desk: d } = await show($, word.startsWith('offen') ? 'offen' : 'tag')
    return { text: isPlaced ? 'Das Logbuch ist offen.' : listOf(d) }
  })

  on('ui.render', { component: 'AbovePromptList' }, ($, e, next) => next({ ...e, props: { ...e.props, rows: madeWay(e.props.rows, 'logbuch') } }))
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || e.props.isWorking) return next(e)
    const row = await read($, evening)
    if (!row || (await $.clock.now()) >= row.until) return next(e)
    const elements = $.ui.resolve(e)
    const { Box, Text, Button } = elements
    const outfit = outfitOf(await read($, shared))
    return (
      <Box flexDirection="column">
        <Box flexDirection="row" alignItems="center" gap={1}>
          {e.surface !== 'terminal' && 'Svg' in elements ? <elements.Svg source={figure('lesen', outfit, moves)} alt={ALT} width={60} height={48} isInteractive /> : <Text color={shellOf(outfit.tone).base}>▟█▙</Text>}
          <Box flexDirection="row" flexWrap="wrap" alignItems="center" gap={1} flexShrink={1}>
            <Text>{eveningText(row.done, row.open)}</Text>
            <Button key="ansehen" variant="primary" onPress={async () => {
              await update($, evening, () => null)
              if (!(await show($, 'tag', row.day)).isPlaced) $.ui.toast('Das Logbuch liess sich nicht öffnen. Versuch es mit /logbuch.')
            }}>{LABELS.view}</Button>
            <Button key="schliessen" onPress={() => update($, evening, () => null)}>{LABELS.close}</Button>
          </Box>
        </Box>
        {await next(e)}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const elements = $.ui.resolve(e)
    const { Box, Text, Button } = elements
    const [d, code] = await Promise.all([read($, desk), read($, shared)])
    const outfit = outfitOf(code)
    const left = d.loose.filter(l => !l.isDone).length
    const before = d.days.filter(x => x < d.day).at(-1)
    const after = d.days.find(x => x > d.day)
    const isDay = d.view === 'tag'
    const point = (key: string, p: Point, project: string, places: Place[], more = '') => (
      <Box key={key} flexDirection="row" flexWrap="wrap" gap={1}>
        <Box flexDirection="row" gap={1} flexShrink={1}>
          <Button key={`haken:${key}`} label={p.isDone ? 'Wieder öffnen' : 'Abhaken'} onPress={() => mark($, places, p.id, !p.isDone)}>{p.isDone ? '☑' : '☐'}</Button>
          <Box flexShrink={1}><Text dimColor={p.isDone}>{`${p.text}${more}`}</Text></Box>
        </Box>
        {!p.isDone && <Button key={`weiter:${key}`} onPress={() => goOn($, project === d.here ? p.text : `${project}: ${p.text}`)}>{LABELS.go}</Button>}
      </Box>
    )
    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" alignItems="center" gap={1}>
          {e.surface !== 'terminal' && 'Svg' in elements ? <elements.Svg source={figure('lesen', outfit, moves)} alt={ALT} width={70} height={56} isInteractive /> : <Text color={shellOf(outfit.tone).base}>▟█▙</Text>}
          <Box flexDirection="column" flexShrink={1}>
            <Text bold>{!d.day ? 'Logbuch' : isDay ? dayText(d.day, d.today) : 'Noch offen'}</Text>
            <Text dimColor>{!d.day ? 'Tippe /logbuch, um es zu laden.' : isDay ? `${countText(d.entries)}, ${looseOf(d.entries).length} offen` : `${left} offen, aus den letzten ${LOOSE_DAYS} Tagen`}</Text>
          </Box>
        </Box>
        <Box flexDirection="row" flexWrap="wrap" gap={1}>
          {isDay && before && <Button key="frueher" onPress={() => load($, 'tag', before)}>{LABELS.earlier}</Button>}
          {isDay && after && <Button key="spaeter" onPress={() => load($, 'tag', after)}>{LABELS.later}</Button>}
          {isDay ? <Button key="offenes" onPress={() => load($, 'offen', d.day)}>{`${LABELS.loose} (${left})`}</Button> : <Button key="tag" onPress={() => load($, 'tag', d.day)}>{LABELS.day}</Button>}
          <Button key="laden" onPress={() => load($, d.view, d.day === d.today ? '' : d.day)}>{LABELS.reload}</Button>
        </Box>
        {d.note !== '' && <Text color="warning">{d.note}</Text>}
        {isDay && d.summary && (
          <Box flexDirection="column">
            <Text>{d.summary.text}</Text>
            {d.summary.isOld && <Text dimColor>Seither kam Neues dazu.</Text>}
          </Box>
        )}
        {isDay && d.day !== '' && d.entries.length === 0 && <Text dimColor>{d.day === d.today ? 'Heute steht noch nichts im Logbuch. Einträge kommen, sobald Claude etwas geändert oder ausgeführt hat.' : 'An diesem Tag steht nichts im Logbuch.'}</Text>}
        {isDay && byProject(d.entries).map(group => (
          <Box key={group.project} flexDirection="column" gap={1}>
            <Text bold color="suggestion">{group.project}</Text>
            {group.entries.map(entry => (
              <Box key={`${entry.session}:${entry.id}`} flexDirection="column">
                <Text dimColor>{`${timeText(entry)}${entry.isForeign ? ', von selbst' : ''}`}</Text>
                <Text bold>{entry.title}</Text>
                {entry.done.map((x, i) => <Text key={`fertig:${i}`}>{x}</Text>)}
                {entry.files.length > 0 && <Text dimColor wrap="truncate-end">{filesText(entry)}</Text>}
                {entry.commits.map((x, i) => <Text key={`commit:${i}`} dimColor wrap="truncate-end">{`Commit: ${x}`}</Text>)}
                {entry.open.map(p => point(`${entry.session}:${entry.id}:${p.id}`, p, entry.project, [{ day: entry.day, session: entry.session, entry: entry.id }]))}
              </Box>
            ))}
          </Box>
        ))}
        {!isDay && d.loose.length === 0 && <Text dimColor>Es ist nichts offen.</Text>}
        {!isDay && [...new Set(d.loose.map(l => l.project))].map(project => (
          <Box key={project} flexDirection="column">
            <Text bold color="suggestion">{project}</Text>
            {d.loose.filter(l => l.project === project).map(l => point(`${project}:${l.id}`, l, project, l.places, ` (${dayText(l.day, d.today).split(',')[0]}${l.day < shiftDay(d.today, -6) ? `, ${dayText(l.day, d.today).split(', ')[1]}` : ''})`))}
          </Box>
        ))}
        {isDay && d.entries.length > 0 && (
          <Box flexDirection="row" flexWrap="wrap" gap={1}>
            {d.isWriting ? <Text dimColor>{LABELS.summing}</Text> : (!d.summary || d.summary.isOld) && <Button key="fazit" onPress={() => sum($, d.day)}>{d.summary ? LABELS.again : LABELS.sum}</Button>}
            <Button key="kopieren" onPress={async press => {
              const done = await $.ui.copy({ text: markdownOf(d.day, d.entries, d.summary && !d.summary.isOld ? d.summary.text : ''), surface: press.surface }).catch(() => ({ isCopied: false, reason: 'refused' }) as const)
              $.ui.toast(done.isCopied ? 'Der Tag ist kopiert.' : COPY_FAILED[done.reason])
            }}>{LABELS.copy}</Button>
          </Box>
        )}
      </Box>
    )
  })
}
