import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Desk, Entry, Place, Point, Tally } from '../types'
import { byProject, dayOf, dayText, eveningText, filesText, isSessionId, LOOSE_DAYS, looseOf, markdownOf, markOf, minuteOf, record, settle, shiftDay, tick, timeText } from './book'
import type { Turn } from './book'
import { fileName, isFollowUp, MAX_POINT, MAX_TITLE, openPoints, outcomeOf, projectName, promptLine, traceOf } from './extract'
import { figure, shellOf } from './figure'
import { change, claimEvening, entriesOf, keepSummary, pages, prune, readSummary } from './files'
import { ALT, COPY_FAILED, KEEPER, LABELS } from './look'
import { favoriteOf, readFavorite } from './shared'
import { summarize } from './summary'
import { clean, hashOf, scrub } from './text'

const PANE = 'logbuch'
const NO_TALLY: Tally = { prompt: '', files: [], commits: [], hasWorked: false }
const EMPTY_DESK: Desk = { view: 'tag', day: '', today: '', days: [], entries: [], loose: [], summary: null, isWriting: false, note: '' }
const tally = atom({ plugin: 'logbuch', key: 'tally' } as const, NO_TALLY, { shape: 'tally-1' })
const desk = atom({ plugin: 'logbuch', key: 'desk' } as const, EMPTY_DESK, { shape: 'desk-1' })
const evening = atom({ plugin: 'logbuch', key: 'evening' } as const, null, { shape: 'evening-1' })
const title = atom({ plugin: 'logbuch', key: 'title' } as const, '')
const shared = atom({ plugin: 'logbuch', key: 'favorite' } as const, '')

/** One turn after the other goes into the book. */
let writing: Promise<unknown> = Promise.resolve()
/** The evening this session has already asked for, so it asks the disk once. */
let askedFor = ''
let isSumming = false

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

/** Puts one finished turn into the book. */
async function write($: EngineInterface, did: Tally, answer: string): Promise<void> {
  // A claude that another session's shell started is a tool of that session, whose own turn tells of it.
  if (await $.env.get('CLAUDE_CODE_CHILD_SESSION').catch(() => undefined)) return
  const [session, root, name, { now, local, day }] = await Promise.all([$.session.id(), $.session.root().catch(() => $.session.cwd()), read($, title), timeOf($)])
  if (!isSessionId(session)) return
  const [prompt, outcome, files, commits, points] = await Promise.all([
    keepable($, did.prompt, MAX_TITLE), keepable($, outcomeOf(answer), MAX_POINT), keepables($, did.files.map(f => fileName(f, root)), 200), keepables($, did.commits, 120),
    Promise.all(openPoints(answer).map(async (p): Promise<Point> => {
      const text = await keepable($, p.text, MAX_POINT)
      return { ...p, text, id: hashOf(text.toLowerCase()) }
    })),
  ])
  const turn: Turn = { project: projectName(root), prompt, name: await keepable($, name, MAX_TITLE), minute: minuteOf(local), at: now, outcome, files, commits, open: points.filter(p => p.text), hasWorked: did.hasWorked }
  // Work that goes past midnight: the page of yesterday gets its questions settled, and its task lends its name.
  const eve = shiftDay(day, -1)
  const own = (await pages($)).filter(p => p.session === session)
  if (own.some(p => p.day === eve) && !own.some(p => p.day === day)) {
    let last: Entry | undefined
    await change($, eve, session, entries => {
      last = entries.at(-1)
      return prompt ? settle(entries) : undefined
    }).catch(() => undefined)
    if (!turn.name && last && isFollowUp(prompt)) turn.name = last.title
  }
  await change($, day, session, entries => record(entries, turn, prompt !== ''))
}

async function isPaneOpen($: EngineInterface): Promise<boolean> {
  return (await $.ui.panes().catch(() => [])).some(p => p.id === PANE && p.isPlaced)
}

/** Reads what a view shows. The day view keeps to days with entries, and today. */
async function load($: EngineInterface, view: Desk['view'], wanted = '', note = ''): Promise<Desk> {
  const { day: today } = await timeOf($)
  const day = wanted || today
  const [all, recent, kept] = await Promise.all([pages($), entriesOf($, { from: shiftDay(today, 1 - LOOSE_DAYS), to: today }), readSummary($, day)])
  const entries = day > shiftDay(today, -LOOSE_DAYS) && day <= today ? recent.filter(e => e.day === day) : await entriesOf($, { from: day, to: day })
  const next: Desk = {
    view, day, today, days: [...new Set([...all.map(p => p.day), today])].sort(), entries, loose: looseOf(recent),
    summary: kept ? { text: kept.text, isOld: kept.mark !== markOf(entries) } : null, isWriting: isSumming, note,
  }
  await update($, desk, () => next)
  return next
}

/** Once a day, after an answer in the evening, one session says how the day went. */
async function considerEvening($: EngineInterface, from: number): Promise<void> {
  const { now, local, day } = await timeOf($)
  if (minuteOf(local) < from || askedFor === day) return
  // Without a screen the evening is left to a session that has one.
  if (!(await $.session.surfaces().catch(() => [])).length) return
  const entries = await entriesOf($, { from: day, to: day })
  if (!entries.length) return
  askedFor = day
  if (!(await claimEvening($, day))) return
  const until = now + 86_400_000 - (local % 86_400_000)
  await update($, evening, () => ({ day, until, done: entries.length, open: looseOf(entries).length }))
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
  } catch (error) {
    await update($, desk, d => ({ ...d, note: wordsOf(error) }))
  }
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

  on('turn.start', async ($, e, next) => {
    if (!e.agentId) {
      const prompt = promptLine(e.text)
      // Work of a turn that was broken off goes with the next answer, under its own prompt.
      await update($, tally, t => (t.hasWorked && t.prompt ? t : { ...t, prompt })).catch(() => undefined)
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
      if (trace.hasWorked) {
        await update($, tally, t => ({
          ...t, hasWorked: true,
          files: trace.file && !t.files.includes(trace.file) ? [...t.files, trace.file].slice(0, 40) : t.files,
          commits: [...new Set([...t.commits, ...trace.commits])].slice(-20),
        })).catch(() => undefined)
      }
    }
    return ran
    // Keeping a book must never stand in the way of a tool.
  }).catch(($, e, next) => next(e))
  on('turn.complete', async ($, e, next) => {
    if (!e.agentId && e.reason === 'answer') {
      const did = await read($, tally).catch(() => NO_TALLY)
      await update($, tally, () => NO_TALLY).catch(() => undefined)
      writing = writing.then(async () => {
        await write($, did, e.answer).catch(error => $.ui.log(`Logbuch: Eintrag nicht geschrieben. ${wordsOf(error)}`, { to: 'debug' }))
        if (hasRow) await considerEvening($, from)
        const d = await read($, desk)
        if (d.day && (await isPaneOpen($))) await load($, d.view, d.day === d.today ? '' : d.day)
      }).catch(() => undefined)
    }
    return next(e)
  })
  on('session.end', async ($, e, next) => {
    // After a /clear the process goes on with another conversation.
    await update($, tally, () => NO_TALLY).catch(() => undefined)
    await update($, title, () => '').catch(() => undefined)
    return next(e)
  })

  on('command.run', { command: 'logbuch' }, async ($, e) => {
    const word = (e.args ?? '').trim().toLowerCase()
    const { isPlaced, desk: d } = await show($, word.startsWith('offen') ? 'offen' : 'tag')
    return { text: isPlaced ? 'Das Logbuch ist offen.' : listOf(d) }
  })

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
    const point = (key: string, p: Point, places: Place[], more = '') => (
      <Box key={key} flexDirection="row" gap={1}>
        <Button key={`haken:${key}`} label={p.isDone ? 'Wieder öffnen' : 'Abhaken'} onPress={() => mark($, places, p.id, !p.isDone)}>{p.isDone ? '☑' : '☐'}</Button>
        <Box flexShrink={1}><Text dimColor={p.isDone}>{`${p.text}${more}`}</Text></Box>
      </Box>
    )
    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" alignItems="center" gap={1}>
          {e.surface !== 'terminal' && 'Svg' in elements ? <elements.Svg source={figure('lesen', outfit, moves)} alt={ALT} width={70} height={56} isInteractive /> : <Text color={shellOf(outfit.tone).base}>▟█▙</Text>}
          <Box flexDirection="column" flexShrink={1}>
            <Text bold>{!d.day ? 'Logbuch' : isDay ? dayText(d.day, d.today) : 'Noch offen'}</Text>
            <Text dimColor>{!d.day ? 'Tippe /logbuch, um es zu laden.' : isDay ? `${d.entries.length} erledigt, ${looseOf(d.entries).length} offen` : `${left} offen, aus den letzten ${LOOSE_DAYS} Tagen`}</Text>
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
                <Text dimColor>{timeText(entry)}</Text>
                <Text bold>{entry.title}</Text>
                {entry.done.map((x, i) => <Text key={`fertig:${i}`}>{x}</Text>)}
                {entry.files.length > 0 && <Text dimColor wrap="truncate-end">{filesText(entry)}</Text>}
                {entry.commits.map((x, i) => <Text key={`commit:${i}`} dimColor wrap="truncate-end">{`Commit: ${x}`}</Text>)}
                {entry.open.map(p => point(`${entry.session}:${entry.id}:${p.id}`, p, [{ day: entry.day, session: entry.session, entry: entry.id }]))}
              </Box>
            ))}
          </Box>
        ))}
        {!isDay && d.loose.length === 0 && <Text dimColor>Es ist nichts offen.</Text>}
        {!isDay && [...new Set(d.loose.map(l => l.project))].map(project => (
          <Box key={project} flexDirection="column">
            <Text bold color="suggestion">{project}</Text>
            {d.loose.filter(l => l.project === project).map(l => point(`${project}:${l.id}`, l, l.places, ` (${dayText(l.day, d.today).split(',')[0]}${l.day < shiftDay(d.today, -6) ? `, ${dayText(l.day, d.today).split(', ')[1]}` : ''})`))}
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
