// The book itself: entries of one session and one day, how turns merge into them, and how a day reads.
import type { Entry, Kept, Loose, Point } from '../types'
import { isFollowUp, MAX_POINT, MAX_TITLE } from './extract'
import type { Source } from './extract'
import { clean, hashOf, scrub } from './text'

export const KEEP_DAYS = 60
/** How far back the list of open points looks. */
export const LOOSE_DAYS = 14
export const NO_TITLE = 'Ohne Titel'
const FOREIGN_TITLE = 'Nachricht aus einer anderen Sitzung'
const MAX_FILES = 12
const MAX_COMMITS = 8
const MAX_DONE = 3
const MAX_OPEN = 12
const MAX_ENTRIES = 60
const MIN = 60_000

export type Turn = { project: string; prompt: string; name: string; minute: number; at: number; outcome: string; files: string[]; commits: string[]; open: Point[]; hasWorked: boolean
  source?: Source
  /** The project is only the parent folder's name; the turn itself did not show one. */
  isVague?: boolean
  /** The answer named all that is open, so what it left out is done. */
  tellsAll?: boolean
  /** The entry this turn belongs to, where that is known. */
  into?: string
  /** Done by an agent after its turn had ended: it answers nothing the person was asked meanwhile. */
  isLate?: boolean
}

const union = (a: readonly string[], b: readonly string[]) => [...new Set([...a, ...b])]
const rootsOf = (text: string) => new Set((text.toLowerCase().match(/[\p{L}\d]{5,}/gu) ?? []).map(w => w.slice(0, 6)))
function isAlike(a: string, b: string): boolean {
  const [x, y] = [rootsOf(a), rootsOf(b)]
  const both = [...x].filter(w => y.has(w)).length
  return both >= 2 && both * 2 >= Math.min(x.size, y.size)
}

/** Whether a turn goes on with the task of the entry before it. */
export function isSameTask(last: Entry, turn: Turn): boolean {
  const gap = turn.at - last.at
  if (last.project !== turn.project || gap > 180 * MIN) return false
  // Nobody answers there: such turns belong together where they bear the same name or touch the same files.
  if (turn.source === 'fremd') return last.title === titleOf(turn) || (gap <= 60 * MIN && turn.files.some(f => last.files.includes(f)))
  if (isFollowUp(turn.prompt) || isAlike(last.title, turn.prompt)) return true
  // A short answer to the question the last turn closed with.
  if (!turn.isLate && turn.prompt.length <= 80 && last.open.some(p => p.kind === 'frage' && !p.isDone)) return true
  if (turn.commits.length > 0 && turn.files.length === 0) return true
  return gap <= 60 * MIN && turn.files.some(f => last.files.includes(f))
}

/** Questions the person has written on after are answered, or no longer matter. */
export const settle = (entries: readonly Entry[]): Entry[] => entries.map(e => (e.open.some(p => p.kind === 'frage' && !p.isDone) ? { ...e, open: e.open.filter(p => p.kind !== 'frage' || p.isDone) } : e))

function openAfter(before: readonly Point[], now: readonly Point[], tellsAll: boolean): Point[] {
  // A new list takes the place of the old one. What it leaves out is ticked, not deleted, so it can be taken back.
  const old = before.map((p): Point => {
    const isNamed = now.some(n => n.id === p.id)
    if (p.isDropped && isNamed) return { id: p.id, text: p.text, kind: p.kind, isDone: false }
    return tellsAll && !isNamed && p.kind === 'punkt' && !p.isDone && !p.isKept ? { ...p, isDone: true, isDropped: true } : p
  })
  // The person's own tick stays, also where the answer names the point again.
  const all = [...old, ...now.filter(p => !old.some(o => o.id === p.id))]
  const over = all.length - MAX_OPEN
  if (over <= 0) return all
  const drop = new Set([...all.filter(p => p.isDone), ...all.filter(p => !p.isDone)].slice(0, over))
  return all.filter(p => !drop.has(p))
}

const doneAfter = (old: readonly string[], now: string) => {
  const all = now ? union(old, [now]) : [...old]
  // The first one says what it was about, the newest how it ended.
  return all.length <= MAX_DONE ? all : [all[0] as string, ...all.slice(1 - MAX_DONE)]
}

/** Where the newest entry of the turn's own kind stands: the person's tasks and those that came by themselves go on side by side. */
export const spotOf = (entries: readonly Entry[], source: Source | undefined) => entries.findLastIndex(e => source === 'folge' || (e.isForeign === true) === (source === 'fremd'))

/** The session's day after one more turn. A turn that only answered a question leaves no entry. */
export function record(entries: readonly Entry[], turn: Turn, isOwnPrompt = true): Entry[] {
  const known = entries.findIndex(e => turn.into !== undefined && e.id === turn.into)
  const spot = known >= 0 ? known : spotOf(entries, turn.source)
  const last = entries[spot]
  if (turn.isVague && last && isFollowUp(turn.prompt) && turn.source !== 'fremd') turn = { ...turn, project: last.project }
  const isSame = last !== undefined && (known >= 0 || isSameTask(last, turn))
  const all = isOwnPrompt ? settle(entries) : [...entries]
  if (!turn.hasWorked) {
    // Nothing new to write down, but an answer that gives the whole state of the task still counts.
    return isSame && turn.tellsAll ? all.map((e, i) => (i === spot ? { ...e, open: openAfter(e.open, turn.open, true) } : e)) : all
  }
  const base: Entry = isSame
    ? (all[spot] as Entry)
    : { id: hashOf(`${turn.at}:${turn.prompt}`), project: turn.project, title: titleOf(turn), from: turn.minute, to: turn.minute, at: turn.at, done: [], files: [], hasMoreFiles: false, commits: [], open: [], ...(turn.source === 'fremd' || turn.source === 'folge' ? { isForeign: true as const } : {}) }
  const files = union(base.files, turn.files)
  const next: Entry = {
    ...base, to: Math.max(base.to, turn.minute), at: turn.at, done: doneAfter(base.done, turn.outcome),
    files: files.slice(0, MAX_FILES), hasMoreFiles: base.hasMoreFiles || files.length > MAX_FILES,
    commits: union(base.commits, turn.commits).slice(-MAX_COMMITS), open: openAfter(base.open, turn.open, turn.tellsAll === true),
  }
  return (isSame ? all.map((e, i) => (i === spot ? next : e)) : [...all, next]).slice(-MAX_ENTRIES)
}

/** What was asked for; where that says nothing by itself, the session's name. */
const titleOf = (turn: Turn) => (turn.source === 'fremd' ? turn.prompt || turn.name || FOREIGN_TITLE : isFollowUp(turn.prompt) ? turn.name || turn.prompt : turn.prompt) || NO_TITLE

export function tick(entries: readonly Entry[], entry: string, point: string, isDone: boolean): Entry[] | undefined {
  if (!entries.some(e => e.id === entry && e.open.some(p => p.id === point))) return undefined
  return entries.map(e => (e.id === entry ? { ...e, open: e.open.map(p => (p.id === point ? { id: p.id, text: p.text, kind: p.kind, isDone, ...(isDone ? {} : { isKept: true as const }) } : p)) } : e))
}

// ---- files

const NAME = /^(\d{4}-\d\d-\d\d)_([A-Za-z0-9-]{8,64})\.json$/
export const isSessionId = (id: string) => /^[A-Za-z0-9-]{8,64}$/.test(id)
export const pageName = (day: string, session: string) => `${day}_${session}.json`
export const summaryName = (day: string) => `${day}.fazit.json`
export const eveningName = (day: string) => `${day}.abend`
export function pageOf(name: string): { day: string; session: string } | undefined {
  const m = NAME.exec(name)
  return m ? { day: m[1] as string, session: m[2] as string } : undefined
}
/** The day of any file of ours, or undefined for a name that is not ours. */
export const dayOfName = (name: string): string | undefined => pageOf(name)?.day ?? /^(\d{4}-\d\d-\d\d)\.(?:fazit\.json|abend)$/.exec(name)?.[1]

export const textOf = (entries: readonly Entry[]) => `${JSON.stringify({ v: 1, entries })}\n`

const texts = (value: unknown, max: number, each: number) => (Array.isArray(value) ? value.map(v => clean(v, each)).filter(Boolean).slice(0, max) : [])
const whole = (value: unknown, max: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(0, Math.floor(value))) : 0)

/** The entries in a file's text; undefined where it is no page of this version. Odd fields are dropped one by one. */
export function parse(text: string): Entry[] | undefined {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return undefined
  }
  const { v, entries } = (raw ?? {}) as { v?: unknown; entries?: unknown }
  if (v !== 1 || !Array.isArray(entries)) return undefined
  return entries.slice(-MAX_ENTRIES).flatMap((e): Entry[] => {
    if (typeof e !== 'object' || e === null) return []
    const id = clean(e.id, 20)
    if (!/^[a-z0-9]+$/.test(id)) return []
    const open = (Array.isArray(e.open) ? e.open : []).slice(0, MAX_OPEN).flatMap((p: Partial<Point> | null): Point[] => {
      const text = clean(p?.text, MAX_POINT)
      return text && p ? [{ id: hashOf(text.toLowerCase()), text, kind: p.kind === 'frage' ? 'frage' : 'punkt', isDone: p.isDone === true, ...(p.isDropped === true && p.isDone === true ? { isDropped: true as const } : {}), ...(p.isKept === true && p.isDone !== true ? { isKept: true as const } : {}) }] : []
    })
    return [{
      id, project: clean(e.project, 60) || 'Ohne Projekt', title: clean(e.title, MAX_TITLE) || NO_TITLE, from: whole(e.from, 1439), to: whole(e.to, 1439), at: whole(e.at, 8.64e15),
      done: texts(e.done, MAX_DONE, MAX_POINT), files: texts(e.files, MAX_FILES, 200), hasMoreFiles: e.hasMoreFiles === true, commits: texts(e.commits, MAX_COMMITS, 120), open, ...(e.isForeign === true ? { isForeign: true as const } : {}),
    }]
  })
}

// ---- days

export const dayOf = (local: number) => new Date(local).toISOString().slice(0, 10)
export const minuteOf = (local: number) => Math.floor((((local % 86_400_000) + 86_400_000) % 86_400_000) / MIN)
export const shiftDay = (day: string, by: number) => dayOf(Date.parse(`${day}T00:00:00Z`) + by * 86_400_000)
const WEEK = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag']
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
export function dayText(day: string, today = ''): string {
  const d = new Date(`${day}T00:00:00Z`)
  const name = day === today ? 'Heute' : today && day === shiftDay(today, -1) ? 'Gestern' : WEEK[d.getUTCDay()]
  return `${name}, ${d.getUTCDate()}. ${MONTHS[d.getUTCMonth()]}${day.slice(0, 4) === today.slice(0, 4) ? '' : ` ${day.slice(0, 4)}`}`
}
const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
export const timeText = (e: Entry) => (e.from === e.to ? clock(e.from) : `${clock(e.from)}–${clock(e.to)}`)
/** How many things the person got done; what a schedule or another session asked for does not count. */
export const doneOf = (entries: readonly Entry[]) => entries.filter(e => !e.isForeign).length
export const countText = (entries: readonly Entry[]) => {
  const own = doneOf(entries)
  return `${own} erledigt${own < entries.length ? `, ${entries.length - own} von selbst` : ''}`
}
export const filesText = (e: Entry) => {
  if (!e.files.length) return ''
  const count = e.hasMoreFiles ? `Über ${e.files.length} Dateien` : e.files.length === 1 ? '1 Datei' : `${e.files.length} Dateien`
  return `${count}: ${e.files.map(f => f.split('/').pop()).join(', ')}${e.hasMoreFiles ? ' …' : ''}`
}

// ---- reading

/** The projects of a day, the one worked in last first, each with its entries in the order of the day. */
export function byProject<T extends Entry>(entries: readonly T[]): { project: string; entries: T[] }[] {
  const all = new Map<string, T[]>()
  for (const e of [...entries].sort((a, b) => a.from - b.from || a.at - b.at)) all.set(e.project, [...(all.get(e.project) ?? []), e])
  const latest = (list: T[]) => Math.max(...list.map(e => e.at))
  return [...all].map(([project, list]) => ({ project, entries: list })).sort((a, b) => latest(b.entries) - latest(a.entries))
}

/** Every open point once, the newest first. */
export function looseOf(entries: readonly Kept[]): Loose[] {
  const all = new Map<string, Loose>()
  for (const e of [...entries].sort((a, b) => b.at - a.at)) {
    for (const p of e.open) {
      if (p.isDone) continue
      const key = `${e.project}\n${p.id}`
      const place = { day: e.day, session: e.session, entry: e.id }
      const known = all.get(key)
      if (known) known.places.push(place)
      else all.set(key, { ...p, project: e.project, day: e.day, places: [place] })
    }
  }
  return [...all.values()]
}

export const eveningText = (done: number, open: number) => `Heute: ${done === 1 ? '1 Sache' : `${done} Sachen`} erledigt, ${open ? `${open} offen` : 'nichts offen'}`

/** Changes with every new or continued entry, not with a tick. */
export const markOf = (entries: readonly Entry[]) => hashOf([...entries].map(e => `${e.id}:${e.at}`).sort().join('|'))

export function markdownOf(day: string, entries: readonly Entry[], summary = ''): string {
  const parts = [`# Logbuch: ${dayText(day)}`, ...(summary ? [summary] : [])]
  for (const group of byProject(entries)) {
    parts.push(`## ${group.project}`, group.entries.map(e => [
      `- **${timeText(e)}** ${e.title}${e.isForeign ? ' (von selbst)' : ''}`,
      ...e.done.map(d => `  - ${d}`),
      ...(e.files.length ? [`  - ${filesText(e)}`] : []),
      ...e.commits.map(c => `  - Commit: ${c}`),
      ...e.open.map(p => `  - [${p.isDone ? 'x' : ' '}] ${p.text}`),
    ].join('\n')).join('\n'))
  }
  return `${parts.join('\n\n')}\n`
}

/** The day in few words for the model. Scrubbed once more: a file could have been edited by hand. */
export function digestOf(day: string, entries: readonly Entry[]): string {
  const rows = byProject(entries).flatMap(g => g.entries.map(e => ({
    ...(e.isForeign ? { vonSelbst: true } : {}), zeit: timeText(e), projekt: g.project, aufgabe: e.title, ergebnis: e.done, dateien: e.hasMoreFiles ? `über ${e.files.length}` : e.files.length, commits: e.commits,
    offen: e.open.filter(p => !p.isDone).map(p => p.text), abgehakt: e.open.filter(p => p.isDone).map(p => p.text),
  })))
  while (rows.length > 1 && JSON.stringify(rows).length > 9000) rows.splice(Math.floor(rows.length / 2), 1)
  return scrub(`${dayText(day)}\n${rows.map(r => JSON.stringify(r)).join('\n')}`)
}
