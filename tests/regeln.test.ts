import { expect, test } from 'claude-code/testing'

import type { Entry, Kept } from '../types'
import { byProject, dayOf, dayOfName, dayText, eveningText, filesText, isSameTask, looseOf, markdownOf, markOf, minuteOf, pageOf, parse, record, shiftDay, textOf, tick, timeText } from '../hooks/book'
import type { Turn } from '../hooks/book'
import { commitsOf, fileName, foldersIn, isFollowUp, isLooking, openPoints, outcomeOf, projectName, promptLine, tellsAllOpen, traceOf } from '../hooks/extract'
import { clean, hashOf, scrub, shorten } from '../hooks/text'

const MIN = 60_000
const T0 = Date.UTC(2026, 11, 23, 14, 0, 0)
const points = (...all: string[]) => all.map(text => ({ id: hashOf(text.toLowerCase()), text, kind: text.endsWith('?') ? 'frage' as const : 'punkt' as const, isDone: false }))
const turn = (after: number, more: Partial<Turn> = {}): Turn => ({ project: 'shop', prompt: 'Baue den Warenkorb für den Shop', name: '', minute: 840 + after, at: T0 + after * MIN, outcome: '', files: ['src/cart.ts'], commits: [], open: [], hasWorked: true, ...more })

test('the first own line of a prompt becomes the title', () => {
  expect(promptLine('\n## Bau mir **bitte** eine Seite. Danach noch viel mehr Text.\nZeile zwei')).toBe('Bau mir bitte eine Seite.')
  expect(promptLine('<pasted_content id="1">Fremdes\nZeug</pasted_content id="1">\nWas ist hier falsch gelaufen')).toBe('Was ist hier falsch gelaufen')
  expect(promptLine('<task-notification><id>3</id>fertig</task-notification>')).toBe('')
  expect(promptLine('```js\nlet a = 1\n```\nErklär und repariere das')).toBe('Erklär und repariere das')
  expect(promptLine('[Image #1] Mach den Kopf kleiner')).toBe('Mach den Kopf kleiner')
  expect([...promptLine('wort '.repeat(80))].length <= 100).toBe(true)
  expect(promptLine('')).toBe('')
  expect(promptLine('Schau dir das an\n<pasted_content id="1">Fremdes ohne Ende')).toBe('Schau dir das an')
  expect(promptLine('<pasted_content id="1">Fremdes ohne Ende')).toBe('')
  expect(promptLine(`<pasted_content id="1">${'File "x", in <module>\n'.repeat(20_000)}</pasted_content id="1">\nWarum kommt dieser Fehler`)).toBe('Warum kommt dieser Fehler')
  expect(promptLine(`Warum kommt dieser Fehler\n${'File "x", in <module>\n'.repeat(20_000)}`)).toBe('Warum kommt dieser Fehler')
})
test('follow-ups are told from new tasks', () => {
  for (const p of ['', 'ja', 'Ja, mach das', 'weiter', 'ok commit', 'nein, lieber blau', 'mach weiter mit dem Rest', 'und die Fusszeile auch']) expect([p, isFollowUp(p)]).toEqual([p, true])
  for (const p of ['Mach mir eine Landingpage', 'Baue den Warenkorb für den Shop', 'Jana braucht eine neue Seite']) expect([p, isFollowUp(p)]).toEqual([p, false])
})
test('commands that only look are no work', () => {
  for (const c of ['ls -la', 'cd /w && grep -rn "a => b" src | head -5', 'git -C /w status', 'git log --oneline 2>/dev/null', 'cat a 2>&1 | wc -l', "sed -n '1,5p' x", "find . -name '*.ts'"]) expect([c, isLooking(c)]).toEqual([c, true])
  for (const c of ['npm test', 'echo hi > a.txt', 'sed -i s/a/b/ x', 'find . -name x -delete', 'git commit -m x', 'cat <<EOF > a\nx\nEOF', 'ls && rm a', 'echo $(rm a)', 'echo "$(rm a)"']) expect([c, isLooking(c)]).toEqual([c, false])
})
test('asking a tool for its state is a look, using it is work', () => {
  for (const c of ['node --version', 'python3 -V', 'gh pr view 12', 'gh run list --limit 3', 'gh pr checks', 'npm ls --depth 0', 'npm outdated']) expect([c, isLooking(c)]).toEqual([c, true])
  for (const c of ['pytest -v', 'cp -v a b', 'gh pr merge 12', 'gh release create v1', 'npm install', 'npm view-all', 'rm --version x']) expect([c, isLooking(c)]).toEqual([c, false])
  expect(foldersIn('cd shop && ls; git -C "/w/mein blog" status; (cd \'../x\' && pwd); cd - && cd "$HOME"')).toEqual(['shop', '/w/mein blog', '../x'])
})
test('only a whole list or a plain word says all that is open', () => {
  for (const a of ['Noch offen:\n- Tests', '## Noch offen\n\n1. Tests', 'Gebaut. Es ist nichts mehr offen.', 'Noch offen: nichts.', '**Offen:**\n- nichts', 'Offen: keine Punkte.', 'Noch offen: nichts mehr.', 'Noch offen: –']) expect([a, tellsAllOpen(a)]).toEqual([a, true])
  for (const a of ['Nächste Schritte:\n- Tests', 'Noch offen: der Versand.', 'Soll ich weitermachen?', 'Im Kopf ist nichts mehr offen, im Fuss schon.', 'Alles gebaut.', 'Noch offen: nichts ausser den Tests.', 'Noch offen:\n- Keine Tests für die Kasse\n- Versand', 'Offen: kein Impressum.']) expect([a, tellsAllOpen(a)]).toEqual([a, false])
})
test('commits are read from git, else from the command', () => {
  expect(commitsOf('git add . && git commit -m "x"', '[main (root-commit) abc1234] Erster Stand\n 1 file changed')).toEqual(['Erster Stand'])
  expect(commitsOf('git commit -q -m "Warenkorb gebaut\n\nMehr"', '')).toEqual(['Warenkorb gebaut'])
  expect(commitsOf("git -C /w commit -q -m \"$(cat <<'EOF'\nKopf kleiner\n\nCo-Authored-By: x\nEOF\n)\"", '')).toEqual(['Kopf kleiner'])
  expect(commitsOf("git commit -qam 'Klein'", '')).toEqual(['Klein'])
  expect(commitsOf('git commit -m "x"', 'nothing to commit, working tree clean')).toEqual([])
  expect(commitsOf('git commit --dry-run -m "x"', '')).toEqual([])
  expect(commitsOf('git log', '[main abc1234] x')).toEqual([])
  expect(commitsOf('git commit-tree -m "x"', '')).toEqual([])
})
test('what a tool call says about the work', () => {
  expect(traceOf('Edit', { file_path: '/w/a.ts' }, '')).toEqual({ hasWorked: true, commits: [], file: '/w/a.ts' })
  expect(traceOf('Write', { file_path: '/private/tmp/x' }, '')).toEqual({ hasWorked: true, commits: [] })
  expect(traceOf('Read', { file_path: '/w/a.ts' }, '').hasWorked).toBe(false)
  expect(traceOf('Agent', {}, '').hasWorked).toBe(false)
  expect(traceOf('mcp__a__list_things', {}, '').hasWorked).toBe(false)
  expect(traceOf('mcp__a__create_thing', {}, '').hasWorked).toBe(true)
  expect([fileName('/w/src/a.ts', '/w/'), fileName('/x/y/z/a.ts', '/w')]).toEqual(['src/a.ts', 'z/a.ts'])
  expect([projectName('/w/shop/'), projectName('/w/shop/.claude/worktrees/flink-1'), projectName('/')]).toEqual(['shop', 'shop', 'Ohne Projekt'])
})
test('open points: lists, sentences, boxes and the last question', () => {
  const texts = (a: string) => openPoints(a).map(p => `${p.kind}: ${p.text}`)
  expect(texts('Fertig.\n\n**Noch offen:**\n- Tests für `cart.ts`\n  - und zwar viele\n- Bild *fehlt*\n\nDas war es.\n- kein Punkt')).toEqual(['punkt: Tests für cart.ts', 'punkt: Bild fehlt'])
  expect(texts('## Nächste Schritte\n1. Domain verbinden\n2. Livegang')).toEqual(['punkt: Domain verbinden', 'punkt: Livegang'])
  expect(texts('Alles gebaut. Noch offen: der Versand. Als Nächstes würde ich die Kasse bauen.')).toEqual(['punkt: der Versand.', 'punkt: Als Nächstes würde ich die Kasse bauen.'])
  expect(texts('- [x] Eins\n- [ ] Zwei')).toEqual(['punkt: Zwei'])
  expect(texts('Gebaut.\n\nSoll ich es auch veröffentlichen?')).toEqual(['frage: Soll ich es auch veröffentlichen?'])
  expect(texts('Kann ich sonst noch etwas tun?')).toEqual([])
  expect(texts('Noch offen: nichts.')).toEqual([])
  expect(texts('Offen: keine Punkte.')).toEqual([])
  expect(texts('```\nTODO: x bauen\n```\nFertig.')).toEqual([])
  expect(texts('Die Tür ist offen. Der Laden läuft.')).toEqual([])
  expect(openPoints(`Noch offen:\n${Array.from({ length: 30 }, (_, i) => `- Punkt Nummer ${i}`).join('\n')}`).length).toBe(6)
})
test('the outcome is the first sentence, where it says something', () => {
  expect(outcomeOf('## Titel\n\nDer **Warenkorb** ist gebaut. Mehr dazu unten.')).toBe('Der Warenkorb ist gebaut.')
  for (const a of ['', 'Hier die Liste:', 'Soll ich?', '- Punkt', 'Ok.', 'Noch offen: alles']) expect(outcomeOf(a)).toBe('')
})

test('keys and passwords never survive', () => {
  // Put together here, so that no scanner takes this file for one that holds keys. All of them are made up.
  const secrets = [`sk-${'ant-api03-abcdefghijklmnop'}`, `ghp_${'abcdefghijklmnop1234'}`, `AKIA${'IOSFODNN7EXAMPLE'}`, `eyJ${'hbGciOiJIUzI1.eyJzdWIi.abc'}`, 'Passwort ist hunter22!', `DB_PASSWORD=${'supergeheim'}`, 'a1b2c3d4e5f6a7b8c9d0e1f2', `wJalrXUtnFEMI/${'K7MDENG/bPxRfiCY123EXAMPLE'}`, 'Bearer abcdefghijk']
  for (const s of secrets) {
    const kept = scrub(`Nimm ${s} dafür`)
    expect(kept).toContain('[entfernt]')
    expect(kept).not.toContain(s)
  }
  expect(scrub('postgres://ron:geheim@host/db')).toBe('postgres://[entfernt]@host/db')
  expect(scrub(`-----BEGIN RSA PRIVATE ${'KEY'}-----\nabc\n-----END RSA PRIVATE KEY-----`)).toBe('[entfernt]')
  // A key at the cut is gone before anything is cut.
  expect(promptLine(`${'x '.repeat(45)}${secrets[0]}`)).not.toContain('sk-')
  for (const plain of ['src/components/Warenkorb/index.tsx', 'Der Token-Zähler zählt richtig', 'Geschwindigkeitsbegrenzung', 'https://example.com/a/b']) expect(scrub(plain)).toBe(plain)
})
/** The same table as in Eselsohr, plus the marks the value ends with. All of it is made up. */
const TOLD = [
  'Das FTP-Passwort für den Server ist Sommer2024!',
  'Das Passwort für den FTP-Server ist Sommer2024!, lade die Seite hoch',
  'Logge dich ein mit admin / Hunter2xy! und schau nach',
  'Mein PW: Katze99!x',
  'WLAN Passwort lautet: SonnenBlume',
  'Passwort lautet SonnenBlume',
  'Das Kennwort vom Router: Berg-See-77',
  'mein Passwort: Sonnenblume',
  'Das Datenbankpasswort ist jetzt Katze99!x',
  'Das Passwort ist wie folgt: Katze99!x',
  'Das Passwort für den Server ist «Katze99!x»',
  'Das Passwort, das wir für FTP nehmen, ist Katze99!x',
  'Zugangsdaten: admin/Hunter2xy!',
  'Login als admin / Hunter2xy!',
  'The password for the server is Summer2024!',
  'Die PIN für die Karte ist 4711',
  'Der API-Key für den Test ist abc123def',
  'Das Passwort für ftp.beispiel.ch ist Sommer2024!',
  'Das Passwort für admin@beispiel.ch ist Sommer2024!',
  'Passwort für https://beispiel.ch/admin: Sommer2024!',
  'Das Passwort für den «Shop» ist Katze99!x',
  'Nutze immer das Passwort Sommer2024!',
  'Benutzer admin, Passwort Katze99!x',
]
const HARMLESS = [
  'Das Passwort im Login ist kaputt',
  'Das Passwort im Login ist kaputt!',
  'Speichere das Passwort nie im Code, das ist wichtig!',
  'Das Passwort im Formular ist **wichtig**',
  'Das Passwort lautet immer anders',
  'Zeig das Passwort im Formular nie an',
  'Passwort-Felder immer mit Label',
  'Für das Passwort im Login gilt: mindestens zwölf Zeichen',
  'Pin immer die Version: react@18.2',
  'Das Secret in der .env heisst STRIPE_KEY_2',
  'Das Token Limit ist 4000',
  'Teste den Login immer unter app/login2',
  'Teste immer mit Chrome / Safari17',
  'Lies das Token aus der Datei config/v2.json',
  'Das Passwort muss mindestens 12 Zeichen haben',
  'Nutze für das Passwort immer argon2id',
  'Passwort-Regel: 12 Zeichen, 1 Ziffer',
  'Prüfe den Login immer auf https://beispiel.ch/app2',
]
test('a password told in a sentence goes and the sentence stays, talk about passwords is left alone', () => {
  const values = ['Sommer2024', 'Hunter2xy', 'Katze99', 'SonnenBlume', 'Sonnenblume', 'Berg-See-77', 'Summer2024', '4711', 'abc123def']
  for (const text of TOLD) {
    const kept = scrub(text)
    expect([text, kept.includes('[entfernt]'), values.some(v => kept.includes(v))]).toEqual([text, true, false])
  }
  for (const text of HARMLESS) expect(scrub(text)).toBe(text)
  // Claude's answers count tokens; a bare number is none.
  for (const text of ['Die Anzahl Token pro Tag ist 120000', 'Die Token im Kontext: 45k', 'Der API-Key fehlt noch in der Konfiguration', 'Das Secret ist gesetzt und geprüft']) expect(scrub(text)).toBe(text)
  expect(scrub('Das Token für den Test ist abc123def')).toBe('Das Token für den Test ist [entfernt]')
  expect(scrub(TOLD[1]!)).toBe('Das Passwort für den FTP-Server ist [entfernt], lade die Seite hoch')
  expect(scrub('Baue die Seite für das Passwort\nBis: 2027')).toBe('Baue die Seite für das Passwort\nBis: 2027')
  const from = Date.now()
  for (const long of ['passwort '.repeat(700), 'login mit a '.repeat(500), `passwort${' a'.repeat(3000)}`, 'x'.repeat(6000), `login ${'a/'.repeat(3000)}`]) scrub(long)
  expect(Date.now() - from < 1000).toBe(true)
})
test('cleaning leaves one plain line', () => {
  expect(clean('a\n\u202Eb\u200B\u001b[31m', 50)).toBe('a b[31m')
  expect(clean(7, 5)).toBe('')
  expect(shorten('eins zwei drei vier', 12)).toBe('eins zwei…')
})

test('turns on the same task become one entry', () => {
  let day = record([], turn(0, { outcome: 'Warenkorb gebaut.', open: points('Tests schreiben', 'Soll ich committen?') }))
  day = record(day, turn(10, { prompt: 'ja', outcome: 'Eingecheckt.', files: [], commits: ['Warenkorb'] }))
  day = record(day, turn(20, { prompt: 'Der Knopf unten soll grüner werden', files: ['src/cart.ts', 'src/a.css'], outcome: 'Grüner.' }))
  day = record(day, turn(30, { prompt: 'weiter', outcome: 'Alles fertig.' }))
  expect(day.length).toBe(1)
  expect(day[0]).toMatchObject({ title: 'Baue den Warenkorb für den Shop', from: 840, to: 870, files: ['src/cart.ts', 'src/a.css'], commits: ['Warenkorb'], done: ['Warenkorb gebaut.', 'Grüner.', 'Alles fertig.'] })
  // The question was answered, the named point stays.
  expect(day[0]!.open.map(p => p.text)).toEqual(['Tests schreiben'])
})
test('another task, project or a long pause starts a new entry', () => {
  const day = record([], turn(0))
  expect(record(day, turn(5, { prompt: 'Schreibe die Datenschutzseite neu', files: ['privacy.md'] })).length).toBe(2)
  expect(record(day, turn(5, { project: 'blog' })).length).toBe(2)
  expect(record(day, turn(200, { prompt: 'weiter' })).length).toBe(2)
  expect(record(day, turn(90, { prompt: 'Der Knopf unten soll grüner werden' })).length).toBe(2)
  expect(isSameTask(day[0]!, turn(90, { prompt: 'Der Warenkorb im Shop rechnet falsch bei baue' }))).toBe(false)
  expect(isSameTask(day[0]!, turn(90, { prompt: 'Baue im Warenkorb für Schweizer Shops den Rabatt ein, und Baue' }))).toBe(false)
  expect(isSameTask({ ...day[0]!, title: 'Den Warenkorb im Bestellformular bauen' }, turn(90, { prompt: 'Der Warenkorb im Bestellformular rechnet falsch' }))).toBe(true)
})
test('a weak prompt takes the session name for a title', () => {
  expect(record([], turn(0, { prompt: 'ja', name: 'Shop aufräumen' }))[0]!.title).toBe('Shop aufräumen')
  expect(record([], turn(0, { prompt: '', name: '' }))[0]!.title).toBe('Ohne Titel')
})
test('a turn without work leaves no entry, but settles the question', () => {
  expect(record([], turn(0, { hasWorked: false, open: points('Etwas') }))).toEqual([])
  const day = record([], turn(0, { open: points('Soll ich?', 'Rest bauen') }))
  expect(record(day, turn(5, { hasWorked: false, prompt: 'Was heisst das eigentlich genau' }))[0]!.open.map(p => p.text)).toEqual(['Rest bauen'])
  // Nobody wrote: a finished background job answers no question.
  expect(record(day, turn(5, { hasWorked: false, prompt: '' }), false)[0]!.open.length).toBe(2)
})
test('a tick outlives later turns that name the point again', () => {
  const day = record([], turn(0, { open: points('Tests schreiben') }))
  const ticked = tick(day, day[0]!.id, day[0]!.open[0]!.id, true)!
  const next = record(ticked, turn(5, { prompt: 'weiter', open: points('Tests schreiben', 'Bild suchen') }))
  expect(next[0]!.open.map(p => [p.text, p.isDone])).toEqual([['Tests schreiben', true], ['Bild suchen', false]])
  expect(tick(day, 'weg', 'x', true)).toBe(undefined)
  expect(markOf(ticked)).toBe(markOf(day))
  expect(markOf(next)).not.toBe(markOf(day))
})
test('a point the person opened again is not ticked by the next list', () => {
  let day = record([], turn(0, { open: points('Tests schreiben', 'Bild suchen') }))
  day = record(day, turn(5, { prompt: 'weiter', open: points('Bild suchen'), tellsAll: true }))
  const p = day[0]!.open[0]!
  expect([p.text, p.isDone]).toEqual(['Tests schreiben', true])
  day = parse(textOf(tick(day, day[0]!.id, p.id, false)!))!
  day = record(day, turn(9, { prompt: 'weiter', open: points('Bild suchen'), tellsAll: true }))
  expect(day[0]!.open.map(x => x.isDone)).toEqual([false, false])
  expect(tick(day, day[0]!.id, p.id, true)![0]!.open[0]).toEqual({ id: p.id, text: p.text, kind: 'punkt', isDone: true })
})
test('a busy day stays small', () => {
  let day: Entry[] = []
  for (let i = 0; i < 100; i += 1) day = record(day, turn(i, { prompt: 'weiter', files: [`f${i}.ts`], commits: [`c${i}`], outcome: `Schritt ${i} fertig.`, open: points(`Punkt ${i} bauen`) }))
  expect(day.length).toBe(1)
  expect([day[0]!.files.length, day[0]!.commits.length, day[0]!.done.length, day[0]!.open.length]).toEqual([12, 8, 3, 12])
  expect(day[0]!.open.at(-1)!.text).toBe('Punkt 99 bauen')
  expect(filesText(day[0]!)).toContain('Über 12 Dateien: f0.ts')
})

test('a page comes back as written; broken and foreign ones do not', () => {
  const day = record([], turn(0, { open: points('Tests schreiben'), outcome: 'Gebaut.' }))
  expect(parse(textOf(day))).toEqual(day)
  for (const bad of ['', 'null', '[]', '{"v":2,"entries":[]}', textOf(day).slice(0, 40)]) expect(parse(bad)).toBe(undefined)
  const odd = parse(JSON.stringify({ v: 1, entries: [null, 5, { id: '../x' }, { id: 'abc', title: 'a\u202Eb', files: [3, 'x'], from: -4, to: 9999, open: [null, { text: 'da' }] }] }))!
  expect(odd.length).toBe(1)
  expect(odd[0]).toMatchObject({ title: 'ab', project: 'Ohne Projekt', files: ['x'], from: 0, to: 1439, open: [{ text: 'da', isDone: false, kind: 'punkt' }] })
})
test('a page from before still reads, and the new marks come back', () => {
  const old = '{"v":1,"entries":[{"id":"abc","project":"shop","title":"Kopf bauen","from":600,"to":610,"at":5,"done":["Da."],"files":["a.ts"],"hasMoreFiles":false,"commits":[],"open":[{"id":"x","text":"Rest","kind":"punkt","isDone":true}]}]}'
  const [e] = parse(old)!
  expect(e).toEqual({ id: 'abc', project: 'shop', title: 'Kopf bauen', from: 600, to: 610, at: 5, done: ['Da.'], files: ['a.ts'], hasMoreFiles: false, commits: [], open: [{ id: hashOf('rest'), text: 'Rest', kind: 'punkt', isDone: true }] })
  let day = record([], turn(0, { source: 'fremd', open: points('Tests schreiben') }))
  day = record(day, turn(5, { source: 'fremd', tellsAll: true }), false)
  expect(day[0]).toMatchObject({ isForeign: true, open: [{ isDone: true, isDropped: true }] })
  expect(parse(textOf(day))).toEqual(day)
})
test('only names of ours are pages', () => {
  expect(pageOf('2026-12-23_aaaaaaaa-1.json')).toEqual({ day: '2026-12-23', session: 'aaaaaaaa-1' })
  for (const n of ['../2026-12-23_aaaaaaaa.json', '2026-12-23_a/b/c/d/e.json', 'notizen.json', '2026-12-23.json']) expect(dayOfName(n)).toBe(undefined)
  expect([dayOfName('2026-12-23.fazit.json'), dayOfName('2026-12-23.abend')]).toEqual(['2026-12-23', '2026-12-23'])
})
test('days and times read well', () => {
  expect([shiftDay('2026-03-01', -1), shiftDay('2026-12-31', 1)]).toEqual(['2026-02-28', '2027-01-01'])
  expect([dayOf(T0), minuteOf(T0)]).toEqual(['2026-12-23', 840])
  expect([dayText('2026-12-23', '2026-12-23'), dayText('2026-12-22', '2026-12-23'), dayText('2026-12-20', '2026-12-23'), dayText('2026-12-23')]).toEqual(['Heute, 23. Dezember', 'Gestern, 22. Dezember', 'Sonntag, 20. Dezember', 'Mittwoch, 23. Dezember 2026'])
  expect([eveningText(5, 2), eveningText(1, 0)]).toEqual(['Heute: 5 Sachen erledigt, 2 offen', 'Heute: 1 Sache erledigt, nichts offen'])
})
test('projects, open points and Markdown', () => {
  const kept = (e: Entry, day: string, session: string): Kept => ({ ...e, day, session })
  const a = kept(record([], turn(0, { open: points('Tests schreiben'), commits: ['Korb'], outcome: 'Gebaut.' }))[0]!, '2026-12-22', 's1')
  const b = kept(record([], turn(30, { open: points('Tests schreiben', 'Livegang') }))[0]!, '2026-12-23', 's2')
  const c = kept(record([], turn(10, { project: 'blog', open: points('Tests schreiben') }))[0]!, '2026-12-23', 's3')
  expect(byProject([a, c, b]).map(g => [g.project, g.entries.length])).toEqual([['shop', 2], ['blog', 1]])
  const loose = looseOf([a, b, c])
  expect(loose.map(l => [l.project, l.text, l.day, l.places.length])).toEqual([['shop', 'Tests schreiben', '2026-12-23', 2], ['shop', 'Livegang', '2026-12-23', 1], ['blog', 'Tests schreiben', '2026-12-23', 1]])
  expect(timeText({ ...a, to: 905 })).toBe('14:00–15:05')
  expect(markdownOf('2026-12-22', [a], 'Fazit.')).toBe('# Logbuch: Dienstag, 22. Dezember 2026\n\nFazit.\n\n## shop\n\n- **14:00** Baue den Warenkorb für den Shop\n  - Gebaut.\n  - 1 Datei: cart.ts\n  - Commit: Korb\n  - [ ] Tests schreiben\n')
})
