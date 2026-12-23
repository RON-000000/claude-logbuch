import type { EngineInterface } from 'claude-code'

import type { Entry, Kept } from '../types'
import { dayOfName, eveningName, KEEP_DAYS, pageName, pageOf, parse, shiftDay, summaryName, textOf } from './book'
import { clean } from './text'

// Each session writes its own file per day, so sessions rarely meet. Where they do (a tick from another window),
// a write only lands on the version it was worked out from.

const MAX_BYTES = 512_000
const MAX_PAGES = 400
const TRIES = 8

export async function folderOf($: EngineInterface): Promise<string> {
  const own = await $.env.get('CLAUDE_CONFIG_DIR').catch(() => undefined)
  const home = (await $.env.get('HOME').catch(() => undefined)) || (await $.env.get('USERPROFILE').catch(() => undefined)) || ''
  if (!own && !home) throw new Error('Kein Ordner für das Logbuch gefunden.')
  return `${own || `${home}/.claude`}/krabben/logbuch`
}

/** A page with its version; one that is not there is empty and stands at 0. Undefined while somebody is writing it. */
async function open($: EngineInterface, path: string): Promise<{ entries: Entry[]; version: number } | undefined> {
  if (!(await $.fs.exists(path))) return { entries: [], version: 0 }
  // Stat first, then read: what changes in between shows as another version when writing.
  const stat = await $.fs.stat(path)
  if (stat.kind !== 'file' || stat.isLink || stat.size > MAX_BYTES || stat.version === undefined) throw new Error('Diese Seite lässt sich nicht lesen.')
  const text = String(await $.fs.read(path))
  const entries = parse(text)
  if (entries) return { entries, version: stat.version }
  // Half a page a crash left behind says nothing any more. A whole one of another version is not ours to replace.
  const isTorn = (() => { try { JSON.parse(text); return false } catch { return true } })()
  if (!isTorn) throw new Error('Diese Seite stammt von einer anderen Version der Mod.')
  return (await $.clock.now()) - stat.mtimeMs > 60_000 ? { entries: [], version: stat.version } : undefined
}

/** Changes a page by a function of its entries, worked out anew where somebody else wrote meanwhile. `undefined` means nothing to do. */
export async function change($: EngineInterface, day: string, session: string, edit: (entries: Entry[]) => Entry[] | undefined): Promise<boolean> {
  const path = `${await folderOf($)}/${pageName(day, session)}`
  for (let i = 0; i < TRIES; i += 1) {
    const held = await open($, path)
    if (held) {
      const next = edit(held.entries)
      if (next === undefined) return false
      if (JSON.stringify(next) === JSON.stringify(held.entries)) return true
      // Kept waiting too long it rejects; that is one more miss.
      const put = await $.fs.write(path, textOf(next), { ifVersion: held.version }).catch(() => ({ isSet: false }))
      if (put.isSet) return true
    }
    if (i > 0) await $.clock.sleep(40 * i)
  }
  throw new Error('Das Logbuch wird gerade beschrieben. Versuch es nochmals.')
}

export async function pages($: EngineInterface): Promise<{ day: string; session: string; name: string }[]> {
  const all = await $.fs.list(await folderOf($)).catch(() => [])
  return all.flatMap(f => {
    const page = f.kind === 'file' && !f.isLink && f.size <= MAX_BYTES ? pageOf(f.name) : undefined
    return page ? [{ ...page, name: f.name }] : []
  })
}

/** What the sessions wrote on these days. A page nobody can read is left out, not the whole day. */
export async function entriesOf($: EngineInterface, days: { from: string; to: string }): Promise<Kept[]> {
  const folder = await folderOf($)
  const wanted = (await pages($)).filter(p => p.day >= days.from && p.day <= days.to).sort((a, b) => b.day.localeCompare(a.day)).slice(0, MAX_PAGES)
  const all = await Promise.all(wanted.map(async p => {
    for (let i = 0; i < 2; i += 1) {
      const entries = parse(String(await $.fs.read(`${folder}/${p.name}`).catch(() => '')))
      if (entries) return entries.map(e => ({ ...e, day: p.day, session: p.session }))
    }
    return []
  }))
  return all.flat()
}

/** Takes the evening of a day for this session. Only one gets it, however many ask. */
export async function claimEvening($: EngineInterface, day: string): Promise<boolean> {
  return (await $.fs.write(`${await folderOf($)}/${eveningName(day)}`, 'gezeigt\n', { ifVersion: 0 })).isSet
}

export async function readSummary($: EngineInterface, day: string): Promise<{ mark: string; text: string } | undefined> {
  try {
    const raw = JSON.parse(String(await $.fs.read(`${await folderOf($)}/${summaryName(day)}`)))
    const text = clean(raw?.text, 1200)
    return raw?.v === 1 && text ? { mark: String(raw.mark), text } : undefined
  } catch {
    return undefined
  }
}
export async function keepSummary($: EngineInterface, day: string, mark: string, text: string): Promise<void> {
  await $.fs.write(`${await folderOf($)}/${summaryName(day)}`, `${JSON.stringify({ v: 1, mark, text })}\n`)
}

/** Removes what is older than the book keeps, by the date in the name. Names that are not ours are never touched. */
export async function prune($: EngineInterface, today: string): Promise<void> {
  const folder = await folderOf($)
  const oldest = shiftDay(today, -KEEP_DAYS)
  for (const f of await $.fs.list(folder).catch(() => [])) {
    const day = dayOfName(f.name)
    if (day && day < oldest && f.kind === 'file' && !f.isLink) await $.fs.remove(`${folder}/${f.name}`).catch(() => undefined)
  }
}
