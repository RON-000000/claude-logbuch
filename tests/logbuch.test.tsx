import { expect, mock, test } from 'claude-code/testing'

const DIR = '/cfg/krabben/logbuch'
const A = 'aaaaaaaa-1111'
const B = 'bbbbbbbb-2222'
const MIN = 60_000
/** 14:00 on the wall clock, which runs an hour ahead of UTC. */
const T0 = Date.UTC(2026, 11, 23, 13, 0, 0)
const DAY = '2026-12-23'
const pageA = `${DIR}/${DAY}_${A}.json`
const pageB = `${DIR}/${DAY}_${B}.json`

type Opts = { files?: Record<string, string>; surfaces?: string[]; haiku?: string | null; env?: Record<string, string>; now?: number; copied?: object; onWrite?: (files: Map<string, string>, path: string, n: number) => void; canRedact?: boolean; isPlaced?: boolean }

// Stands in for the engine: files in memory with versions, two sessions to switch between, a Haiku that says what it is told.
function host(on: any, o: Opts = {}) {
  const files = new Map(Object.entries(o.files ?? {}))
  const versions = new Map<string, number>()
  const seen = new Map<string, string>()
  const state = { session: A, root: '/w/shop', surfaces: o.surfaces ?? ['desktop'], isPaneOpen: false, haiku: o.haiku, tool: {} as object, canFill: true }
  const log = { asked: [] as any[], toasts: [] as string[], copied: [] as any[], filled: [] as any[], rows: [] as string[], removed: [] as string[], opened: 0, ran: 0 }
  let count = 0
  const clock = mock.clock(on, { now: o.now ?? T0 })
  mock.store(on)
  mock.env(on, { CLAUDE_CONFIG_DIR: '/cfg', ...o.env })
  const versionOf = (p: string) => {
    const text = files.get(p)
    if (text === undefined) return 0
    if (seen.get(p) !== text) { seen.set(p, text); versions.set(p, (versions.get(p) ?? 0) + 1) }
    return versions.get(p) as number
  }
  on('fs.exists', (_: any, e: any) => ({ value: files.has(e.path) }))
  on('fs.stat', (_: any, e: any) => {
    if (!files.has(e.path)) throw new Error('fs.stat failed: ENOENT')
    return { value: { kind: 'file', size: files.get(e.path)!.length, mtimeMs: T0, isLink: false, version: versionOf(e.path) } }
  })
  on('fs.read', (_: any, e: any) => {
    if (!files.has(e.path)) throw new Error('fs.read failed: ENOENT')
    return { value: files.get(e.path) }
  })
  on('fs.list', () => ({ value: [...files].filter(([p]) => p.startsWith(`${DIR}/`)).map(([p, text]) => ({ name: p.slice(DIR.length + 1), kind: 'file', size: text.length, mtimeMs: T0, isLink: false })) }))
  on('fs.write', (_: any, e: any) => {
    count += 1
    o.onWrite?.(files, e.path, count)
    if (e.ifVersion !== undefined && e.ifVersion !== versionOf(e.path)) return { value: { isSet: false, version: versionOf(e.path) } }
    files.set(e.path, e.text)
    return { value: { isSet: true, version: versionOf(e.path) } }
  })
  on('fs.remove', (_: any, e: any) => { files.delete(e.path); log.removed.push(e.path); return { value: undefined } })
  on('process.run', () => ({ value: { exitCode: 0, stdout: '+0100\n', stderr: '' } }))
  on('session.id', () => ({ value: state.session }))
  on('session.root', () => ({ value: state.root }))
  on('session.cwd', () => ({ value: state.root }))
  on('session.surfaces', () => ({ value: state.surfaces }))
  on('session.redact', (_: any, e: any) => {
    if (o.canRedact === false) throw new Error('too long')
    return { value: String(e.text ?? e).replace(/geheimwort\S*/g, '[REDACTED]') }
  })
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.end', (_: any, e: any) => ({ sessionId: e.sessionId ?? A }))
  on('classic.UserPromptSubmit', () => ({}))
  on('command.register', () => ({ value: { command: 'logbuch' } }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('tool.call', () => { log.ran += 1; return { result: {}, ...state.tool } })
  on('model.complete', (_: any, e: any) => {
    log.asked.push(e)
    const usage = { input_tokens: 1, output_tokens: 1 }
    return { value: state.haiku === null ? { isAnswered: false, reason: 'api-error', status: 500, error: 'server_error', usage } : { isAnswered: true, text: state.haiku ?? 'Du hast den Warenkorb gebaut. Groß war es nicht.', usage } }
  })
  on('ui.toast', (_: any, e: any) => { log.toasts.push(String(e.text)); return { value: undefined } })
  on('ui.log', () => ({ value: undefined }))
  on('ui.open', () => { log.opened += 1; state.isPaneOpen = o.isPlaced !== false; return { value: { isPlaced: o.isPlaced !== false } } })
  on('ui.panes', () => ({ value: state.isPaneOpen ? [{ id: 'logbuch', isPlaced: true, isShown: true }] : [] }))
  on('ui.copy', (_: any, e: any) => { log.copied.push(e); return { value: o.copied ?? { isCopied: true } } })
  on('prompt.submit', (_: any, e: any) => ({ text: e.text, origin: e.origin }))
  on('prompt.fill', (_: any, e: any) => { log.filled.push({ text: e.text, mode: e.mode }); return { isFilled: state.canFill, text: e.text, cursor: 0 } })
  on('ui.render', ($: any, e: any) => { const { Text } = $.ui.resolve(e); return <Text>engine</Text> })
  return { files, state, log, clock }
}
type H = ReturnType<typeof host>
const row = (more: object = {}) => ({ plugin: 'logbuch', component: 'AbovePrompt', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 90, ...more } })
const PANE = { plugin: 'logbuch', component: 'Pane', requestId: 'logbuch', props: { title: 'Logbuch', isFocused: false, bodyColumns: 40, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} } }
const press = async ($: any, key: string, what: object = PANE) => {
  const ui = await $.ui.mount({ ...what, surface: 'desktop' })
  await ui.press({ key })
  await ui.unmount()
}
const textOf = async ($: any, what: object = PANE, surface = 'desktop') => {
  const ui = await $.ui.mount({ ...what, surface })
  const all = [...(await ui.findAll({ type: 'Text' })), ...(await ui.findAll({ type: 'Button' }))].map((x: any) => x.text).join('\n')
  await ui.unmount()
  return all
}
const keysOf = async ($: any, start: string) => {
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const all = (await ui.findAll({ type: 'Button' })).map((x: any) => String(x.key ?? x.props?.key)).filter((k: string) => k.startsWith(start))
  await ui.unmount()
  return all as string[]
}
let turns = 0
const work = async ($: any, h: H, text: string, answer: string, calls: object[] = [{ tool: 'Edit', file_path: '/w/shop/src/cart.ts', old_string: 'a', new_string: 'b' }], more: object = {}) => {
  turns += 1
  const turnId = `t${turns}`
  await $.turn.start({ turnId, text })
  for (const [i, call] of calls.entries()) await $.tool.call({ tool_use_id: `${turnId}-${i}`, ...call })
  await $.turn.complete({ turnId, answer, durationMs: 1, isAborted: false, reason: 'answer', ...more })
  await h.clock.settle()
}
const entries = (h: H, path = pageA) => JSON.parse(h.files.get(path) ?? '{"entries":[]}').entries as any[]
const logbuch = async ($: any, args = '') => String((await $.command.run({ command: 'logbuch', args, origin: { kind: 'composer' } })).text)
const BUILT = 'Der Warenkorb ist gebaut.\n\nNoch offen:\n- Tests schreiben\n- Versand klären'

test('a finished task is written down: when, where, what and what is open', async ($, on) => {
  const h = host(on)
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  expect(entries(h)).toMatchObject([{ project: 'shop', title: 'Baue den Warenkorb für den Shop', from: 840, to: 840, done: ['Der Warenkorb ist gebaut.'], files: ['src/cart.ts'], open: [{ text: 'Tests schreiben', isDone: false }, { text: 'Versand klären' }] }])
  expect(h.log.asked.length).toBe(0)
  expect([...h.files.keys()]).toEqual([pageA])
})
test('several turns on one task stay one entry, another task gets its own', async ($, on) => {
  const h = host(on)
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  await h.clock.advance(5 * MIN)
  h.state.tool = { result: { stdout: '[main abc1234] Warenkorb gebaut' } }
  await work($, h, 'ja, checke es ein', 'Eingecheckt ist es.', [{ tool: 'Bash', command: 'git commit -am "x"' }])
  h.state.tool = {}
  expect(entries(h).length).toBe(1)
  expect(entries(h)[0]).toMatchObject({ from: 840, to: 845, commits: ['Warenkorb gebaut'], done: ['Der Warenkorb ist gebaut.', 'Eingecheckt ist es.'] })
  await work($, h, 'Schreibe die Datenschutzseite ganz neu', 'Neu geschrieben ist sie.', [{ tool: 'Write', file_path: '/w/shop/privacy.md', content: 'x' }])
  expect(entries(h).map(e => e.title)).toEqual(['Baue den Warenkorb für den Shop', 'Schreibe die Datenschutzseite ganz neu'])
})
test('questions, sub-agent ends, failed calls and broken-off turns make no entry', async ($, on) => {
  const h = host(on)
  await work($, h, 'Was macht diese Datei', 'Sie rechnet.', [{ tool: 'Read', file_path: '/w/shop/a.ts' }, { tool: 'Bash', command: 'ls | head -3' }])
  await work($, h, 'Baue etwas ganz Neues', 'Bericht des Helfers.', undefined, { agentId: 'x' })
  await $.session.end({ reason: 'clear' } as never)
  h.state.tool = { isError: true, text: 'nein' }
  await work($, h, 'Ändere die Farbe im Kopf', 'Das ging nicht.')
  h.state.tool = {}
  expect(h.files.size).toBe(0)
  await work($, h, 'Baue die Suche für den Shop', '', undefined, { reason: 'aborted', isAborted: true })
  expect(h.files.size).toBe(0)
  // What the broken-off turn changed goes with the next answer.
  await work($, h, 'weiter', 'Die Suche ist da.', [])
  expect(entries(h)).toMatchObject([{ title: 'Baue die Suche für den Shop', files: ['src/cart.ts'] }])
  expect(h.log.ran).toBe(5)
})
test('a session another session started writes nothing', async ($, on) => {
  const h = host(on, { env: { CLAUDE_CODE_CHILD_SESSION: '1' } })
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  expect(h.files.size).toBe(0)
})
test('after midnight a new day begins, and the old one keeps its page', async ($, on) => {
  const h = host(on, { now: Date.UTC(2026, 11, 23, 22, 50) })
  await work($, h, 'Baue den Warenkorb für den Shop', 'Der Warenkorb ist gebaut. Soll ich weitermachen?')
  expect(entries(h)[0].open.length).toBe(1)
  // 23:50 becomes 00:05, while UTC is still on the same day.
  await h.clock.advance(15 * MIN)
  await work($, h, 'ja', 'Weiter geht es gut.')
  expect(entries(h)).toMatchObject([{ from: 1430, to: 1430, open: [] }])
  expect(entries(h, `${DIR}/2026-12-24_${A}.json`)).toMatchObject([{ title: 'Baue den Warenkorb für den Shop', from: 5, to: 5 }])
  await logbuch($)
  expect(await textOf($)).toContain('Heute, 24. Dezember')
  await press($, 'frueher')
  const before = await textOf($)
  expect(before).toContain('Gestern, 23. Dezember')
  expect(before).toContain('23:50')
  await press($, 'spaeter')
  expect(await textOf($)).toContain('00:05')
})

test('two sessions write side by side, and the day shows both', async ($, on) => {
  const h = host(on)
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  Object.assign(h.state, { session: B, root: '/w/blog' })
  await work($, h, 'Schreibe einen Beitrag über Krabben', 'Der Beitrag steht.')
  expect([entries(h).length, entries(h, pageB).length]).toEqual([1, 1])
  expect(await logbuch($)).toBe('Das Logbuch ist offen.')
  for (const surface of ['desktop', 'terminal']) {
    const shown = await textOf($, PANE, surface)
    for (const part of ['Heute, 23. Dezember', '2 erledigt, 2 offen', 'shop', 'blog', '14:00', 'Schreibe einen Beitrag über Krabben', 'Der Warenkorb ist gebaut.', '1 Datei: cart.ts', 'Tests schreiben', 'Offenes (2)', 'Zusammenfassen', 'Kopieren']) expect(shown).toContain(part)
  }
})
test('a tick from another window, set in the same moment, is not lost', async ($, on) => {
  let isArmed = false
  const h = host(on, { onWrite: (files, path) => {
    if (!isArmed || path !== pageA) return
    isArmed = false
    const page = JSON.parse(files.get(pageA)!)
    page.entries[0].open[0].isDone = true
    files.set(pageA, JSON.stringify(page))
  } })
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  isArmed = true
  await work($, h, 'weiter', 'Der Rest ist auch da.')
  expect(isArmed).toBe(false)
  expect(entries(h)[0]).toMatchObject({ done: ['Der Warenkorb ist gebaut.', 'Der Rest ist auch da.'], open: [{ text: 'Tests schreiben', isDone: true }, { text: 'Versand klären', isDone: false }] })
})
test('a page in the middle of being written is waited for, not wiped', async ($, on) => {
  const h = host(on)
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  const whole = h.files.get(pageA)!
  h.files.set(pageA, whole.slice(0, 30))
  await work($, h, 'weiter', 'Der Rest ist auch da.')
  expect(h.files.get(pageA)).toBe(whole.slice(0, 30))
  h.files.set(pageA, whole)
  await h.clock.advance(500)
  await h.clock.settle()
  expect(entries(h)[0].done.length).toBe(2)
})
test('a page of another version is left as it is', async ($, on) => {
  const text = '{"v":2,"entries":[]}'
  const h = host(on, { files: { [pageA]: text } })
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  expect(h.files.get(pageA)).toBe(text)
})

test('no key reaches the disk, from the prompt, the answer, a commit or a file name', async ($, on) => {
  const h = host(on)
  const key = `sk-${'ant-api03-abcdefghijklmnop'}`
  await work($, h, `Nimm ${key} für die Kasse im Shop`, `Die Kasse nutzt geheimwort42 jetzt.\n\nNoch offen:\n- ${key} ersetzen\n- Passwort ist hunter22! ändern`, [
    { tool: 'Write', file_path: `/w/shop/${key}`, content: key }, { tool: 'Bash', command: `git commit -q -m "Mit ${key} drin"` },
  ])
  const all = [...h.files.values()].join('\n')
  for (const s of [key, 'geheimwort', 'hunter22']) expect(all).not.toContain(s)
  expect(entries(h)[0].title).toBe('Nimm [entfernt] für die Kasse im Shop')
  expect(entries(h)[0].commits).toEqual(['Mit [entfernt] drin'])
})
test('where the search for credentials fails no words are kept', async ($, on) => {
  const h = host(on, { canRedact: false })
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  expect(entries(h)).toMatchObject([{ title: 'Ohne Titel', done: [], files: [], open: [] }])
})
test('a failed search for credentials ticks nothing off', async ($, on) => {
  const o: Opts = {}
  const h = host(on, o)
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  o.canRedact = false
  await work($, h, 'weiter', 'Mehr ist da.\n\nNoch offen:\n- Versand klären')
  expect(entries(h)[0].open.map((p: any) => p.isDone)).toEqual([false, false])
})
test('neither the whole prompt nor the whole answer is kept', async ($, on) => {
  const h = host(on)
  await work($, h, `Baue den Warenkorb.\n${'Einzelheit '.repeat(50)}`, `Der Warenkorb ist gebaut.\n\n${'Erklärung '.repeat(50)}`)
  const all = [...h.files.values()].join('')
  expect(all).not.toContain('Einzelheit')
  expect(all).not.toContain('Erklärung')
})

test('ticking off and back again, in the day and in the list of open points', async ($, on) => {
  const h = host(on)
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  await logbuch($)
  const [first] = await keysOf($, 'haken:')
  await press($, first!)
  expect(entries(h)[0].open[0].isDone).toBe(true)
  expect(await textOf($)).toContain('1 erledigt, 1 offen')
  await press($, first!)
  expect(entries(h)[0].open[0].isDone).toBe(false)
  await press($, 'offenes')
  const list = await textOf($)
  for (const part of ['Noch offen', '2 offen, aus den letzten 14 Tagen', 'Tests schreiben (Heute)']) expect(list).toContain(part)
  const [loose] = await keysOf($, 'haken:')
  await press($, loose!)
  expect(entries(h)[0].open[0].isDone).toBe(true)
  // It stays on show, so a slip can be taken back; a fresh look leaves it out.
  const ticked = await textOf($)
  for (const part of ['Tests schreiben', '1 offen, aus den letzten 14 Tagen', '☑']) expect(ticked).toContain(part)
  await press($, loose!)
  expect(entries(h)[0].open[0].isDone).toBe(false)
  expect(await textOf($)).toContain('2 offen, aus den letzten 14 Tagen')
  await press($, loose!)
  await press($, 'laden')
  expect(await textOf($)).not.toContain('Tests schreiben')
  expect(await logbuch($, 'offen')).toBe('Das Logbuch ist offen.')
  expect(await textOf($)).toContain('Versand klären')
})
test('a point that is gone says so', async ($, on) => {
  const h = host(on)
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  await logbuch($)
  const [first] = await keysOf($, 'haken:')
  h.files.set(pageA, '{"v":1,"entries":[]}')
  await press($, first!)
  expect(await textOf($)).toContain('Dieser Punkt steht nicht mehr im Logbuch.')
})

test('the model is asked on the press only, and once until something new comes', async ($, on) => {
  const h = host(on)
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  await logbuch($)
  await press($, 'offenes')
  await press($, 'tag')
  expect(h.log.asked.length).toBe(0)
  await press($, 'fazit')
  expect(h.log.asked.length).toBe(1)
  expect(h.log.asked[0]).toMatchObject({ model: 'haiku', effort: 'low' })
  expect(h.log.asked[0].prompt).toContain('Warenkorb')
  const shown = await textOf($)
  expect(shown).toContain('Du hast den Warenkorb gebaut. Gross war es nicht.')
  expect(shown).not.toContain('Zusammenfassen')
  // A tick changes nothing about that, and neither does opening it anew.
  await press($, (await keysOf($, 'haken:'))[0]!)
  await logbuch($)
  expect(await keysOf($, 'fazit')).toEqual([])
  await h.clock.advance(MIN)
  await work($, h, 'weiter', 'Der Rest ist auch da.')
  const old = await textOf($)
  for (const part of ['Der Rest ist auch da.', 'Seither kam Neues dazu.', 'Neu zusammenfassen']) expect(old).toContain(part)
  expect(h.log.asked.length).toBe(1)
  await press($, 'fazit')
  expect(h.log.asked.length).toBe(2)
  expect(await textOf($)).not.toContain('Seither kam Neues dazu.')
})
test('a failed summary is told and not kept', async ($, on) => {
  const h = host(on, { haiku: null })
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  await logbuch($)
  await press($, 'fazit')
  expect(await textOf($)).toContain('Die Zusammenfassung hat nicht geklappt.')
  expect([...h.files.keys()]).toEqual([pageA])
  expect(await keysOf($, 'fazit')).toEqual(['fazit'])
})
test('the day goes to the clipboard as Markdown, and a failure is not called a success', async ($, on) => {
  const o: Opts = { copied: { isCopied: true } }
  const h = host(on, o)
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  await logbuch($)
  await press($, 'kopieren')
  expect(h.log.copied[0].surface).toBe('desktop')
  expect(h.log.copied[0].text).toContain('## shop\n\n- **14:00** Baue den Warenkorb für den Shop\n')
  expect(h.log.copied[0].text).toContain('  - [ ] Tests schreiben')
  o.copied = { isCopied: false, reason: 'no-clipboard' }
  await press($, 'kopieren')
  expect(h.log.toasts).toEqual(['Der Tag ist kopiert.', 'Die Zwischenablage war nicht erreichbar.'])
})

const EVENING = Date.UTC(2026, 11, 23, 17, 5)
test('the evening row comes once a day, in one session, after a turn', async ($, on) => {
  const h = host(on, { now: EVENING - 10 * MIN })
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  expect(await textOf($, row())).toBe('engine')
  await h.clock.advance(10 * MIN)
  await work($, h, 'Was kostet der Versand', 'Neun Franken.', [])
  for (const surface of ['desktop', 'terminal']) {
    const shown = await textOf($, row(), surface)
    for (const part of ['Heute: 1 Sache erledigt, 2 offen', 'Ansehen', 'Schliessen', 'engine']) expect(shown).toContain(part)
  }
  expect(await textOf($, row({ isWorking: true }))).toBe('engine')
  expect(await textOf($, row({ hasSurvey: true }))).toBe('engine')
  await press($, 'schliessen', row())
  expect(await textOf($, row())).toBe('engine')
  await h.clock.advance(10 * MIN)
  await work($, h, 'weiter', 'Noch mehr ist da.')
  expect(await textOf($, row())).toBe('engine')
  expect(h.log.asked.length).toBe(0)
})
test('another session has shown the evening already', async ($, on) => {
  const h = host(on, { now: EVENING, files: { [`${DIR}/${DAY}.abend`]: 'gezeigt\n' } })
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  expect(await textOf($, row())).toBe('engine')
})
test('without a screen the evening is left to others', async ($, on) => {
  const h = host(on, { now: EVENING, surfaces: [] })
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  expect(h.files.has(`${DIR}/${DAY}.abend`)).toBe(false)
  expect(await logbuch($)).toContain('# Logbuch: Mittwoch, 23. Dezember 2026')
  expect(await logbuch($, 'offen')).toBe('- shop: Tests schreiben\n- shop: Versand klären')
})
test('«Ansehen» opens the day, and the row is gone', async ($, on) => {
  const h = host(on, { now: EVENING })
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  await press($, 'ansehen', row())
  expect(h.log.opened).toBe(1)
  expect(await textOf($)).toContain('Heute, 23. Dezember')
  expect(await textOf($, row())).toBe('engine')
})
test('a row nobody closed is gone at midnight', async ($, on) => {
  const h = host(on, { now: EVENING })
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  await h.clock.advance(5 * 60 * MIN)
  expect(await textOf($, row())).toContain('Heute: 1 Sache')
  await h.clock.advance(60 * MIN)
  expect(await textOf($, row())).toBe('engine')
})
test('an empty evening says nothing', async ($, on) => {
  const h = host(on, { now: EVENING })
  await work($, h, 'Was kostet der Versand', 'Neun Franken.', [])
  expect(h.files.size).toBe(0)
  expect(await textOf($, row())).toBe('engine')
})
test('switched off there is no row, but the book goes on', { options: { abendzeile: 'aus' } }, async ($, on) => {
  const h = host(on, { now: EVENING })
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  expect(entries(h).length).toBe(1)
  expect(await textOf($, row())).toBe('engine')
  expect([...h.files.keys()]).toEqual([pageA])
})
test('the hour can be moved', { options: { abend: '15:00' } }, async ($, on) => {
  const h = host(on)
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  expect(await textOf($, row())).toBe('engine')
  await h.clock.advance(60 * MIN)
  await work($, h, 'weiter', 'Der Rest ist auch da.')
  expect(await textOf($, row())).toContain('Heute: 1 Sache')
})

test('what is older than 60 days goes, and only that', async ($, on) => {
  const gone = [`${DIR}/2026-10-23_${A}.json`, `${DIR}/2026-10-23.fazit.json`, `${DIR}/2026-10-23.abend`]
  const stays = [`${DIR}/2026-10-24_${A}.json`, `${DIR}/notizen.txt`, `${DIR}/2020-01-01.md`, pageA]
  const h = host(on, { files: Object.fromEntries([...gone, ...stays].map(p => [p, '{"v":1,"entries":[]}'])) })
  await $.session.start({ cwd: '/w/shop' } as never)
  await h.clock.settle()
  expect([...h.log.removed].sort()).toEqual([...gone].sort())
  expect([...h.files.keys()].sort()).toEqual([...stays].sort())
})
test('the session name stands in where a prompt says nothing', async ($, on) => {
  const h = host(on)
  await $.classic.UserPromptSubmit({ prompt: 'ja', session_title: 'Shop aufräumen' } as never)
  await work($, h, 'ja', 'Aufgeräumt ist es.')
  expect(entries(h)[0].title).toBe('Shop aufräumen')
})
test('the crab is drawn on the desktop, and as text in the terminal', { options: { lieblingskrabbe: 'krabbe:lesen.helm.keins.keiner.6fb0dc' } }, async ($, on) => {
  const h = host(on, { now: EVENING })
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  await logbuch($)
  for (const what of [row(), PANE]) {
    const ui = await $.ui.mount({ ...what, surface: 'desktop' } as never) as any
    const svg = await ui.find({ type: 'Svg' })
    expect(svg?.props.alt).toBe('Eine Krabbe liest im Logbuch')
    expect(String(svg?.props.source)).toContain('#6fb0dc')
    await ui.unmount()
    expect(await textOf($, what, 'terminal')).toContain('▟█▙')
  }
})
test('an empty day and a missing pane still say something', async ($, on) => {
  const h = host(on, { isPlaced: false })
  expect(await logbuch($)).toBe('Heute steht noch nichts im Logbuch.')
  expect(await logbuch($, 'offen')).toBe('Es ist nichts offen.')
  expect(h.log.opened).toBe(2)
  await logbuch($)
  expect(await textOf($)).toContain('Heute steht noch nichts im Logbuch.')
})

// ---- turns the person did not ask for
const edit = (file_path: string) => ({ tool: 'Edit', file_path, old_string: 'a', new_string: 'b' })
const submit = ($: any, kind: string, text: string, more: object = {}) => $.prompt.submit({ text, wait: false, origin: { kind }, ...more })
const PEER = 'Another Claude session sent a message:\n<message from="x">\nBitte die Schriften angleichen\n</message>'
const ASKS = 'Der Warenkorb ist gebaut. Soll ich ihn veröffentlichen?'

test('a message from another session is no task of the person, and answers no question', async ($, on) => {
  const h = host(on, { now: EVENING })
  await submit($, 'peer', PEER)
  await work($, h, PEER, 'Die Schriften sind angeglichen.', [edit('/w/shop/font.css')])
  expect(entries(h)).toMatchObject([{ title: 'Nachricht aus einer anderen Sitzung', isForeign: true }])
  // It does not use up the evening either.
  expect(h.files.has(`${DIR}/${DAY}.abend`)).toBe(false)
  await submit($, 'composer', 'Baue den Warenkorb für den Shop')
  await work($, h, 'Baue den Warenkorb für den Shop', ASKS)
  expect(await textOf($, row())).toContain('Heute: 1 Sache erledigt, 1 offen')
  await work($, h, PEER, 'Verstanden.', [])
  expect(entries(h)[1].open.map((p: any) => p.text)).toEqual(['Soll ich ihn veröffentlichen?'])
  // The person goes on with the own task, not with the one in between.
  await work($, h, PEER, 'Nochmals angepasst.', [edit('/w/shop/font.css')])
  await work($, h, 'ja', 'Veröffentlicht ist er.')
  expect(entries(h).map(e => [e.title, e.done.length, e.open.length])).toEqual([['Nachricht aus einer anderen Sitzung', 2, 0], ['Baue den Warenkorb für den Shop', 2, 0]])
  await logbuch($)
  const shown = await textOf($)
  for (const part of ['1 erledigt, 1 von selbst, 0 offen', '18:05, von selbst']) expect(shown).toContain(part)
})
test('a scheduled turn goes by its task, tagged or known by its origin only', async ($, on) => {
  const h = host(on)
  await work($, h, '<scheduled-task name="wetter-bericht" file="x">\nSchau nach dem Wetter\n</scheduled-task>', 'Es regnet heute.', [{ tool: 'Bash', command: 'python3 wetter.py' }])
  await submit($, 'scheduled-trigger', 'Prüfe die Sicherung der Bilder')
  await work($, h, 'Prüfe die Sicherung der Bilder', 'Alles gesichert.', [{ tool: 'Bash', command: 'python3 bilder.py' }])
  // The origin belonged to that one turn.
  await work($, h, 'Schreibe die Datenschutzseite ganz neu', 'Neu ist sie.', [edit('/w/shop/privacy.md')])
  expect(entries(h).map(e => [e.title, e.isForeign])).toEqual([['wetter-bericht', true], ['Prüfe die Sicherung der Bilder', true], ['Schreibe die Datenschutzseite ganz neu', undefined]])
})
test('what is sent while a turn runs does not change whose turn that is', async ($, on) => {
  const h = host(on)
  await submit($, 'composer', 'Baue den Warenkorb für den Shop')
  await $.turn.start({ turnId: 'm1', text: 'Baue den Warenkorb für den Shop' })
  await submit($, 'peer', 'Bitte die Schriften angleichen', { turnId: 'm1' })
  await $.tool.call({ tool_use_id: 'm1a', ...edit('/w/shop/cart.ts') } as never)
  await $.turn.complete({ turnId: 'm1', answer: 'Gebaut ist er.', durationMs: 1, isAborted: false, reason: 'answer' } as never)
  // Typed over the turn of another session it waits, and then counts as the person's.
  await submit($, 'peer', 'Prüfe das Impressum im Fuss')
  await $.turn.start({ turnId: 'm2', text: 'Prüfe das Impressum im Fuss' })
  await submit($, 'composer', 'Zeichne ein Logo mit Anker', { turnId: 'm2' })
  await $.turn.complete({ turnId: 'm2', answer: 'Es stimmt.', durationMs: 1, isAborted: false, reason: 'answer' } as never)
  await work($, h, 'Zeichne ein Logo mit Anker', 'Gezeichnet ist es.', [edit('/w/shop/logo.svg')])
  expect(entries(h).map(e => [e.title, e.isForeign])).toEqual([['Baue den Warenkorb für den Shop', undefined], ['Zeichne ein Logo mit Anker', undefined]])
})

test('in a folder full of projects each entry finds its own', async ($, on) => {
  const h = host(on, { files: { '/w/alles/shop/.git': '', '/w/alles/blog/package.json': '{}', '/w/alles/blog/.claude/worktrees/flink/.git': '' } })
  h.state.root = '/w/alles'
  await work($, h, 'Baue den Warenkorb für den Shop', 'Gebaut ist er.', [edit('/w/alles/shop/src/cart.ts')])
  await work($, h, 'weiter', 'Geprüft ist er.', [{ tool: 'Bash', command: 'python3 check.py' }])
  await work($, h, 'Schreibe einen Beitrag über Krabben', 'Der Beitrag steht.', [{ tool: 'Bash', command: 'cd blog && python3 neu.py' }])
  await work($, h, 'Übersetze das Impressum ins Englische', 'Übersetzt ist es.', [edit('/w/alles/blog/.claude/worktrees/flink/imprint.md')])
  await work($, h, 'Gleiche alle Fusszeilen einander an', 'Angeglichen sind sie.', [edit('/w/alles/shop/foot.ts'), edit('/w/alles/blog/foot.ts')])
  await work($, h, 'Lade die neuen Schriften herunter', 'Geladen sind sie.', [{ tool: 'Bash', command: 'python3 fonts.py' }])
  expect(entries(h).map(e => [e.project, e.done.length])).toEqual([['shop', 2], ['blog', 1], ['blog', 1], ['alles', 1], ['alles', 1]])
  expect(entries(h)[0].files).toEqual(['src/cart.ts'])
})

test('passwords in plain sentences do not reach the disk', async ($, on) => {
  const h = host(on)
  await work($, h, 'Das Passwort für den Testserver ist Winter1999!, lade die Seite hoch', 'Hochgeladen ist sie.')
  expect(entries(h)[0].title).toBe('Das Passwort für den Testserver ist [entfernt], lade die Seite hoch')
})

test('a new list takes the place of the old one, and nothing open clears it', async ($, on) => {
  const h = host(on)
  await work($, h, 'Baue den Warenkorb für den Shop', 'Gebaut ist er.\n\nNoch offen:\n- Tests schreiben\n- Versandkosten klären')
  await work($, h, 'weiter', 'Die Tests sind da.\n\nNoch offen:\n- Versandkosten mit dem Lager klären')
  const open = () => entries(h)[0].open.filter((p: any) => !p.isDone).map((p: any) => p.text)
  expect(open()).toEqual(['Versandkosten mit dem Lager klären'])
  // Ticked, not deleted: a wrong guess can be taken back.
  expect(entries(h)[0].open.length).toBe(3)
  await work($, h, 'ja', 'Klein ausgebessert.\n\nNächste Schritte:\n- Livegang planen')
  expect(open()).toEqual(['Versandkosten mit dem Lager klären', 'Livegang planen'])
  await work($, h, 'ok', 'Der Versand ist eingebaut. Es ist nichts mehr offen.')
  expect(open()).toEqual([])
  await work($, h, 'weiter', 'Neu geprüft.\n\nNoch offen:\n- Tests schreiben')
  expect(open()).toEqual(['Tests schreiben'])
})

test('the evening row keeps up with the day', async ($, on) => {
  const h = host(on, { now: EVENING })
  await work($, h, 'Baue den Warenkorb für den Shop', 'Gebaut ist er.')
  expect(await textOf($, row())).toContain('Heute: 1 Sache erledigt, nichts offen')
  await work($, h, 'Zeichne ein Logo mit Anker', 'Gezeichnet ist es.\n\nNoch offen:\n- Favicon ableiten', [edit('/w/shop/logo.svg')])
  expect(await textOf($, row())).toContain('Heute: 2 Sachen erledigt, 1 offen')
  await press($, 'schliessen', row())
  await work($, h, 'weiter', 'Noch mehr ist da.')
  expect(await textOf($, row())).toBe('engine')
})
test('what another session did shows with the next turn', async ($, on) => {
  const h = host(on, { now: EVENING })
  await work($, h, 'Baue den Warenkorb für den Shop', 'Gebaut ist er.')
  h.files.set(pageB, h.files.get(pageA)!)
  await $.turn.start({ turnId: 'n1', text: 'Was kostet der Versand' })
  await h.clock.settle()
  expect(await textOf($, row())).toContain('Heute: 2 Sachen erledigt')
})

test('a question answered with a search agent or a look at a version is no task', async ($, on) => {
  const h = host(on)
  await work($, h, 'Wie läuft die Anmeldung im Shop ab', 'Über ein Formular.', [{ tool: 'Agent', prompt: 'suche', description: 'x', subagent_type: 'Explore' }])
  await work($, h, 'Welche Version von Node ist hier drauf', 'Node 24.', [{ tool: 'Bash', command: 'node --version' }])
  await work($, h, 'Ist der Pull Request schon durch', 'Ja.', [{ tool: 'Bash', command: 'gh pr view 12 --json state' }])
  expect(h.files.size).toBe(0)
})
test('what an agent does after its turn goes under that turn, not under the next question', async ($, on) => {
  const h = host(on)
  const start = 'Baue den Warenkorb mit einem Agenten'
  await $.turn.start({ turnId: 'g1', text: start })
  await $.turn.start({ turnId: 'a1-1', text: 'los', agentId: 'a1' })
  await $.turn.complete({ turnId: 'g1', answer: 'Der Agent läuft.', durationMs: 1, isAborted: false, reason: 'answer' } as never)
  await $.turn.start({ turnId: 'g2', text: 'Was heisst eigentlich Idempotenz auf Deutsch' })
  await $.tool.call({ tool_use_id: 'bg', agentId: 'a1', ...edit('/w/shop/src/cart.ts') } as never)
  await $.turn.complete({ turnId: 'g2', answer: 'Dass Wiederholen nichts ändert.', durationMs: 1, isAborted: false, reason: 'answer' } as never)
  await h.clock.settle()
  expect(h.files.size).toBe(0)
  await $.turn.complete({ turnId: 'a1-1', agentId: 'a1', answer: 'Report', durationMs: 1, isAborted: false, reason: 'answer' } as never)
  await h.clock.settle()
  expect(entries(h)).toMatchObject([{ title: start, files: ['src/cart.ts'], done: [] }])
  // The turn that tells of it adds how it ended.
  await submit($, 'task-notification', '<task-notification>fertig</task-notification>')
  await work($, h, '<task-notification>fertig</task-notification>', 'Der Warenkorb ist gebaut.\n\nNoch offen:\n- Tests schreiben', [])
  expect(entries(h)).toMatchObject([{ title: start, done: ['Der Warenkorb ist gebaut.'], open: [{ text: 'Tests schreiben' }] }])
  expect(entries(h)[0].isForeign).toBe(undefined)
})

test('«Weitermachen» puts a point into the input box, with its project where that is another', async ($, on) => {
  const h = host(on)
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  await logbuch($)
  const [first] = await keysOf($, 'weiter:')
  await press($, first!)
  h.state.root = '/w/blog'
  await logbuch($, 'offen')
  await press($, (await keysOf($, 'weiter:'))[0]!)
  expect(h.log.filled).toEqual([{ text: 'Tests schreiben', mode: 'insert' }, { text: 'shop: Tests schreiben', mode: 'insert' }])
  expect(h.log.toasts).toEqual([])
  h.state.canFill = false
  await press($, (await keysOf($, 'weiter:'))[0]!)
  expect(h.log.toasts).toEqual(['Das Eingabefeld ist gerade nicht erreichbar.'])
  // A point that is done offers nothing to go on with.
  await press($, (await keysOf($, 'haken:'))[0]!)
  expect((await keysOf($, 'weiter:')).length).toBe(1)
})

test('the row makes way for louder and higher ones, told by the trees as they are drawn', async ($, on) => {
  const { log, clock, files, state } = host(on, { now: EVENING })
  on('ui.render', { component: 'AbovePromptList' }, (_: any, e: any, next: any) => { log.rows = e.props.rows.map((r: any) => r.plugin); return next(e) })
  await work($, { log, clock, files, state }, 'Baue den Warenkorb für den Shop', BUILT)
  const drawn = async (what: object) => {
    const ui = await $.ui.mount({ ...what, surface: 'desktop' } as never) as any
    const tree = await ui.drawn()
    await ui.unmount()
    return tree
  }
  const own = { plugin: 'logbuch', tree: await drawn(row()) }
  expect(JSON.stringify(own.tree)).toContain('Heute: 1 Sache')
  const say = (plugin: string, key?: string) => ({ plugin, tree: { type: 'Box', ...(key ? { key } : {}), props: {}, children: [{ type: 'Text', props: {}, children: [plugin] }] } })
  const left = async (...rows: object[]) => {
    await drawn({ ...row(), component: 'AbovePromptList', props: { ...row().props, rows } })
    return log.rows
  }
  expect(await left(own)).toEqual(['logbuch'])
  expect(await left(own, say('krabbenkasse'))).toEqual(['logbuch', 'krabbenkasse'])
  expect(await left(own, say('krabbenkasse', 'laut'))).toEqual(['krabbenkasse'])
  expect(await left(say('eselsohr'), own)).toEqual(['eselsohr'])
  expect(await left(own, say('rettungsring'))).toEqual(['rettungsring'])
  // Nothing is lost: once the others are gone it stands there again.
  expect(await left(own)).toEqual(['logbuch'])
})

// ---- found in review
const NEXT = `${DIR}/2026-12-24_${A}.json`
test('after midnight a foreign turn and an own one each keep to their own task', async ($, on) => {
  const h = host(on, { now: Date.UTC(2026, 11, 23, 22, 50), files: { '/w/alles/shop/.git': '' } })
  h.state.root = '/w/alles'
  await work($, h, 'Baue den Warenkorb für den Shop', ASKS, [edit('/w/alles/shop/a.ts')])
  await work($, h, PEER, 'Angeglichen ist es.', [edit('/w/alles/shop/font.css')])
  await h.clock.advance(15 * MIN)
  await work($, h, PEER, 'Nochmals angeglichen.', [edit('/w/alles/shop/font.css')])
  await work($, h, 'ja', 'Weiter ist es.', [{ tool: 'Bash', command: 'python3 x.py' }])
  // The question of yesterday is answered, although the other session wrote first today.
  expect(entries(h)[0].open).toEqual([])
  expect(entries(h, NEXT).map(e => [e.title, e.project, e.isForeign])).toEqual([['Nachricht aus einer anderen Sitzung', 'shop', true], ['Baue den Warenkorb für den Shop', 'shop', undefined]])
})
test('late work of an agent is no answer to the question of another task', async ($, on) => {
  const h = host(on)
  await $.turn.start({ turnId: 'q1', text: 'Baue den Warenkorb mit einem Agenten' })
  await $.turn.start({ turnId: 'a2-1', text: 'los', agentId: 'a2' })
  await $.turn.complete({ turnId: 'q1', answer: 'Der Agent läuft.', durationMs: 1, isAborted: false, reason: 'answer' } as never)
  await work($, h, 'Zeichne ein Logo mit Anker', 'Gezeichnet ist es. Soll ich es blau machen?', [edit('/w/shop/logo.svg')])
  await $.tool.call({ tool_use_id: 'late', agentId: 'a2', ...edit('/w/shop/src/cart.ts') } as never)
  await $.turn.complete({ turnId: 'a2-1', agentId: 'a2', answer: 'Report', durationMs: 1, isAborted: false, reason: 'answer' } as never)
  await h.clock.settle()
  expect(entries(h).map(e => [e.title, e.files])).toEqual([['Zeichne ein Logo mit Anker', ['logo.svg']], ['Baue den Warenkorb mit einem Agenten', ['src/cart.ts']]])
})
test('that nothing is open counts without a change too, but only for the same task', async ($, on) => {
  const h = host(on)
  await work($, h, 'Baue den Warenkorb für den Shop', BUILT)
  await work($, h, 'Welche Schriften nutzt eigentlich das Impressum', 'Zwei. Es ist nichts mehr offen.', [])
  expect(entries(h)[0].open.map((p: any) => p.isDone)).toEqual([false, false])
  await work($, h, 'ok, und sonst?', 'Es ist nichts mehr offen.', [])
  expect(entries(h)[0]).toMatchObject({ done: ['Der Warenkorb ist gebaut.'], open: [{ isDone: true }, { isDone: true }] })
})
