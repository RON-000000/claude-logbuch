// What a turn did and left open, told from its prompt, its tool calls and its answer. No model, only patterns.
import type { Point } from '../types'
import { clean, hashOf, plain, scrub } from './text'

export const MAX_TITLE = 100
export const MAX_POINT = 160
export const MAX_POINTS = 6
const E = '(?![\\p{L}\\d])'

const withoutCode = (text: string) => text.replace(/(```|~~~)[\s\S]*?(\1|$)/g, '\n')
/** Sentences, near enough: a mark followed by a space and a new start. */
const sentencesOf = (text: string) => text.split(/(?<=[.!?…])\s+(?=[\p{Lu}\d«„"(])/u).map(s => s.trim()).filter(Boolean)

/** The first line of a prompt in the person's own words: pasted blocks, tags and code do not count. */
export function promptLine(text: string): string {
  // Pasted blocks go first, an unclosed one to its end; of the rest the beginning is enough, however long it is.
  const typed = text.replace(/<(pasted_content|system-reminder)\b[^<>]*>[\s\S]*?(?:<\/\1[^<>]*>|$)/gi, '\n').trimStart().slice(0, 6000)
  const own = withoutCode(typed)
    .replace(/<([a-z][\w-]*)(?:\s[^<>]*)?>[\s\S]*?<\/\1(?:\s[^<>]*)?>/gi, '\n')
    .replace(/<\/?[a-z][^<>\n]*>/gi, ' ')
    .replace(/\[(?:Image|Bild|Pasted text)[^\]]*\]/gi, ' ')
  // Scrubbed before it is cut, since half a key no longer looks like one.
  const line = scrub(own).split('\n').map(l => plain(l.replace(/^\s*(?:[-*>#]+|\d+[.)])\s+/, ''))).find(l => /\p{L}{2}/u.test(l)) ?? ''
  const first = sentencesOf(line)[0] ?? ''
  return clean(first.split(/\s+/).length >= 3 ? first : line, MAX_TITLE)
}

/**
 * Where a turn came from. 'selbst': the person asked. 'fremd': another session, a schedule or a channel did.
 * 'folge': something of an earlier turn has finished. '': nobody told, which is taken as the person.
 */
export type Source = '' | 'selbst' | 'folge' | 'fremd'
const FOREIGN = new Set(['peer', 'peer-send-message', 'scheduled-trigger', 'coordinator', 'channel'])
export function sourceOf(kind: string | undefined, text: string): Source {
  if (kind === 'task-notification' || /^\s*<task-notification\b/i.test(text)) return 'folge'
  // In the desktop app such a text can also come in as the app's own.
  if (FOREIGN.has(kind ?? '') || /^\s*(?:Another Claude session sent|Background \(from the session|<scheduled-task\b)/i.test(text)) return 'fremd'
  return kind ? 'selbst' : ''
}
/** What a turn nobody typed is called: the name of its task; for a message from elsewhere '', where its first line is no title. */
export function foreignTitle(text: string): string {
  const task = /^\s*<scheduled-task\b[^<>]*\bname="([^"<>]+)"/i.exec(text)?.[1]
  if (task) return clean(scrub(task), MAX_TITLE)
  return /^\s*(?:Another Claude session sent|Background \(from the session)/i.test(text) ? '' : promptLine(text)
}

const FOLLOW = new RegExp(`^(?:ja|jo|jap|jep|ok|okay|gut|super|passt|perfekt|danke|genau|stimmt|weiter|mach (?:weiter|das|es|mal)|und|auch|nochmals?|noch einmal|nein|nö|doch|aber|los|go|yes|yep|no|continue|sure|thanks)${E}`, 'iu')
/** A prompt that only makes sense after the one before, such as «ja, mach das». */
export const isFollowUp = (prompt: string) => prompt === '' || prompt.split(/\s+/).length <= 2 || (prompt.length <= 60 && FOLLOW.test(prompt))

const LOOKS = new Set(['ls', 'cat', 'head', 'tail', 'grep', 'egrep', 'rg', 'find', 'fd', 'wc', 'pwd', 'echo', 'printf', 'which', 'type', 'file', 'stat', 'du', 'df', 'tree', 'cd', 'sort', 'uniq', 'cut', 'tr', 'jq', 'sed', 'awk', 'diff', 'date', 'env', 'ps', 'true', 'basename', 'dirname', 'realpath', 'md5', 'less'])
/** Tools that also change things, with the words after which they only tell. */
const TELLS: Record<string, RegExp> = {
  gh: /^(?:pr|issue|run|repo|release|workflow) (?:view|list|status|checks|diff)$/,
  npm: /^(?:ls|list|view|outdated)(?: |$)/, pnpm: /^(?:ls|list|view|outdated)(?: |$)/, yarn: /^(?:list|info|outdated)(?: |$)/,
}
const SAYS_VERSION = new Set(['node', 'npm', 'pnpm', 'yarn', 'bun', 'deno', 'python', 'python3', 'php', 'ruby', 'java'])
const GIT_LOOKS = new Set(['status', 'log', 'diff', 'show', 'blame', 'grep', 'ls-files', 'rev-parse', 'remote', 'describe', 'shortlog'])
/** A command that only looks around. When in doubt it is none. */
export function isLooking(command: string): boolean {
  // Quoted words are only words, unless the shell runs something in them.
  const bare = command.replace(/'[^']*'/g, 'Q').replace(/"[^"$`]*"/g, 'Q').replace(/(?:\d|&)?>{1,2}\s*\/dev\/null|\d>&\d/g, '')
  if (/[>`]|<<|\$\(/.test(bare)) return false
  return bare.split(/&&|\|\||[;|\n]/).map(p => p.trim()).filter(Boolean).every(part => {
    const [head = '', ...rest] = part.replace(/^(?:\w+=\S*\s+)+/, '').split(/\s+/)
    if (head === 'git') return GIT_LOOKS.has(rest.filter((w, i) => !w.startsWith('-') && rest[i - 1] !== '-C' && rest[i - 1] !== '-c')[0] ?? '')
    if (head === 'find' && /\s-(?:delete|exec|execdir|ok)\b/.test(part)) return false
    if (head === 'sed' && /\s-[a-z]*i/.test(part)) return false
    // -v asks for the version only with some tools, and only alone.
    if (rest.length === 1 && (rest[0] === '--version' || (/^-[vV]$/.test(rest[0] as string) && SAYS_VERSION.has(head)))) return true
    return LOOKS.has(head) || (TELLS[head]?.test(rest.filter(w => !w.startsWith('-')).slice(0, 2).join(' ')) ?? false)
  })
}

const COMMIT = /\bgit\b(?:\s+-[cC]\s+\S+)*\s+commit\b(?![\w-])/
/** The first lines of the commits a command made, from git's own answer, or from the command where git kept quiet. */
export function commitsOf(command: string, output: string): string[] {
  if (!COMMIT.test(command) || /--dry-run\b/.test(command)) return []
  const told = [...output.matchAll(/^\[[^\]\n]+ [0-9a-f]{7,40}\] (.+)$/gm)].map(m => m[1] as string)
  if (told.length) return told
  if (/nothing to commit|nothing added to commit|no changes added/i.test(output)) return []
  const here = /<<-?\s*(["']?)(\w+)\1\n([\s\S]*?)\n\s*\2\b/.exec(command)?.[3]
  const said = here ?? /\s(?:-[a-z]*m|--message)[\s=]+"((?:[^"\\]|\\.)*)"/.exec(command)?.[1] ?? /\s(?:-[a-z]*m|--message)[\s=]+'([^']*)'/.exec(command)?.[1]
  const line = said?.split('\n').map(l => l.trim()).find(Boolean)
  return line ? [line] : []
}

const WRITES = /^(?:Edit|Write|MultiEdit|NotebookEdit)$/
const MAKES = /^(?:create|update|write|send|publish|edit|delete|deploy|add|set|upload|generate|run|build|launch|apply|move|rename|copy|insert|save|fill|batch)/i
const THROWAWAY = /^(?:\/private)?\/(?:tmp|var\/folders)\//
export type Trace = { hasWorked: boolean; file?: string; folders?: string[]; commits: string[] }

/** The folders a command goes to: `cd shop && …`, `git -C /w/shop …`. As written, so they may be relative. */
export function foldersIn(command: string): string[] {
  const found = [...command.matchAll(/(?:^|&&|\|\||[;|(\n])\s*(?:cd|pushd|git\s+-C)\s+(?:"([^"$`]+)"|'([^']+)'|([^\s;&|)"'$`]+))/g)]
  return [...new Set(found.map(m => (m[1] ?? m[2] ?? m[3]) as string))].filter(f => f !== '-' && !f.startsWith('-')).slice(0, 5)
}
/** What one finished tool call says about the work. */
export function traceOf(tool: string, input: Record<string, unknown>, output: string): Trace {
  if (WRITES.test(tool)) {
    const path = input.file_path ?? input.notebook_path
    return { hasWorked: true, commits: [], ...(typeof path === 'string' && !THROWAWAY.test(path) ? { file: path } : {}) }
  }
  if (tool === 'Bash' || tool === 'PowerShell') {
    const command = String(input.command ?? '')
    const folders = foldersIn(command)
    return { hasWorked: !isLooking(command), commits: commitsOf(command, output), ...(folders.length ? { folders } : {}) }
  }
  // Starting an agent is no work yet; what it changes comes by here in its own calls.
  if (tool.startsWith('mcp__')) return { hasWorked: MAKES.test(tool.split('__').slice(2).join('__').replace(/^notion-/, '')), commits: [] }
  return { hasWorked: false, commits: [] }
}

/** A path as the book shows it: from the project's folder, or the last two parts of one elsewhere. */
export function fileName(path: string, root: string): string {
  const base = root.replace(/\/+$/, '')
  return base && path.startsWith(`${base}/`) ? path.slice(base.length + 1) : path.split('/').filter(Boolean).slice(-2).join('/')
}

/** The project's folder name; a worktree of Claude Code's goes by the project it belongs to. */
export function projectName(root: string): string {
  const base = root.replace(/\\/g, '/').replace(/\/\.claude\/worktrees\/.*$/, '').replace(/\/+$/, '')
  return clean(base.split('/').pop() ?? '', 60) || 'Ohne Projekt'
}

const HEAD = '(?:noch offen|offen(?: ist| sind| bleibt| bleiben)?(?: noch)?|offene punkte|(?:es )?bleibt (?:noch )?offen|was noch (?:fehlt|offen ist)|(?:es )?fehlt noch|als nächstes|nächste schritte|noch zu tun|to-?dos?|still open|open points|next steps?|remaining|left to do)'
const HEADING = new RegExp(`^${HEAD}\\s*:?$`, 'iu')
const INLINE = new RegExp(`^${HEAD}\\s*:\\s*(.+)$`, 'iu')
const SENTENCE = new RegExp(`^(?:als nächstes|(?:es )?fehlt noch|noch offen (?:ist|sind)|offen (?:ist|sind|bleibt|bleiben)|next up|still missing)${E}.{6,}`, 'iu')
const NOTHING = /^(?:nichts|keine?s?|none|nothing|nope|[-–—])(?![\p{L}])/iu
const POLITE = /(?:sonst noch|noch etwas|noch was|weiterhelfen|passt das|gefällt|alles klar|anything else|sound good|look good)/i
const BULLET = /^\s*(?:[-*+•]|\d+[.)])\s+(.+)$/

/** What an answer leaves open: a named list, a sentence that says so, unticked boxes, and the question it closes with. */
export function openPoints(answer: string): Point[] {
  const found: { text: string; kind: Point['kind'] }[] = []
  const add = (raw: string, kind: Point['kind']) => {
    const text = clean(scrub(plain(raw)), MAX_POINT)
    if (/\p{L}{3}/u.test(text) && !NOTHING.test(text) && !found.some(f => f.text === text)) found.push({ text, kind })
  }
  const lines = withoutCode(answer).split('\n')
  let isList = false
  for (const line of lines) {
    if (!line.trim()) continue
    const bullet = BULLET.exec(line)
    const box = bullet && /^\[([ xX])\]\s+(.+)$/.exec(bullet[1] as string)
    if (box) {
      if (box[1] === ' ') add(box[2] as string, 'punkt')
      continue
    }
    const text = plain((bullet?.[1] ?? line).replace(/^\s*(?:#+|>)\s*/, ''))
    if (HEADING.test(text)) {
      isList = true
      continue
    }
    const inline = INLINE.exec(text)?.[1]
    if (inline) {
      add(inline, 'punkt')
      isList = false
    } else if (bullet && isList) {
      // What hangs under a point belongs to it.
      if (!/^\s{2,}/.test(line)) add(text, 'punkt')
    } else {
      isList = false
      for (const sentence of sentencesOf(text)) {
        const rest = INLINE.exec(sentence)?.[1]
        if (rest) add(rest, 'punkt')
        else if (SENTENCE.test(sentence) && !/\b(?:nichts|nothing)\b/i.test(sentence)) add(sentence, 'punkt')
      }
    }
  }
  const last = sentencesOf(plain(lines.filter(l => l.trim()).at(-1) ?? '')).at(-1) ?? ''
  if (last.endsWith('?') && !POLITE.test(last)) add(last.replace(/^(?:[-*+•]|\d+[.)])\s+/, ''), 'frage')
  const points = found.filter(f => f.kind === 'punkt').slice(0, MAX_POINTS)
  return [...points, ...found.filter(f => f.kind === 'frage')].map(f => ({ id: hashOf(f.text.toLowerCase()), ...f, isDone: false }))
}

const STILL = new RegExp('^(?:noch offen|offen(?: ist| sind| bleibt| bleiben)?(?: noch)?|offene punkte|(?:es )?bleibt (?:noch )?offen|was noch (?:fehlt|offen ist)|(?:es )?fehlt noch|still open|open points|remaining|left to do)\\s*(:.*)?$', 'iu')
const ALL_DONE = /^(?:(?:es|damit|jetzt|somit|nun|von meiner seite)\s+(?:ist|bleibt)\s+(?:(?:jetzt|damit|somit|nun)\s+)?)?nichts\s+(?:mehr\s+)?offen[.!]*$|^(?:there(?:'s| is) )?nothing (?:is )?(?:left(?: to do)?|(?:still )?open)[.!]*$/iu
/** «Nichts», and no more than that: «nichts ausser den Tests» or «keine Tests für die Kasse» leave something open. */
const ONLY_NOTHING = /^(?:(?:nichts|keine?s?|none|nothing|nope)(?:\s+(?:mehr|weiteres|offen|offenen|punkte|more|else))*|[-–—])\s*[.!]*$/iu
/**
 * Whether an answer gives the whole state of what is open: a list named so, or that nothing is.
 * Next steps, a single sentence and a closing question are no such list.
 */
export function tellsAllOpen(answer: string): boolean {
  const lines = withoutCode(answer).split('\n').filter(l => l.trim())
  return lines.some((line, i) => {
    const text = plain(line.replace(/^\s*(?:#+|>|[-*+•]\s)\s*/, ''))
    if (sentencesOf(text).some(s => ALL_DONE.test(s))) return true
    const named = STILL.exec(text)
    if (!named) return false
    const more = (named[1] ?? '').slice(1).trim()
    if (more) return ONLY_NOTHING.test(more)
    if (!BULLET.test(lines[i + 1] ?? '')) return ONLY_NOTHING.test(plain(lines[i + 1] ?? ''))
    // A point that openPoints takes for «nothing» although it says more leaves the list incomplete.
    const rest = lines.slice(i + 1)
    const end = rest.findIndex(l => !BULLET.test(l))
    return rest.slice(0, end < 0 ? rest.length : end).map(l => plain((BULLET.exec(l) as RegExpExecArray)[1] as string)).every(p => !NOTHING.test(p) || ONLY_NOTHING.test(p))
  })
}

/** The first sentence of an answer, which mostly says how it went. '' where it is only a lead-in, a question or a list. */
export function outcomeOf(answer: string): string {
  const line = withoutCode(answer).split('\n').map(l => l.trim()).find(l => l && !/^(?:#|[-*_]{3,}$|\||>)/.test(l)) ?? ''
  if (BULLET.test(line)) return ''
  const first = sentencesOf(plain(line))[0] ?? ''
  if (!/\p{L}{3}/u.test(first) || /[:?]$/.test(first) || INLINE.test(first) || SENTENCE.test(first) || first.split(/\s+/).length < 2) return ''
  return clean(scrub(first), MAX_POINT)
}
