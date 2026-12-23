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
  const state = { session: A, root: '/w/shop', surfaces: o.surfaces ?? ['desktop'], isPaneOpen: false, haiku: o.haiku, tool: {} as object }
  const log = { asked: [] as any[], toasts: [] as string[], copied: [] as any[], removed: [] as string[], opened: 0, ran: 0 }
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
