// Text as it may be kept: one line, short, without anything that looks like a key.

const GONE = '[entfernt]'
const SECRETS = [
  /-----BEGIN [A-Z ]*KEY[\s\S]*?(?:-----END [A-Z ]*KEY-----|$)/g,
  /\b(?:sk|pk|rk)[-_](?:ant|live|test|proj|or)?[-_]?[A-Za-z0-9_-]{12,}/g,
  /\b(?:gh[pousr]_|github_pat_|glpat-|xox[abeoprs]-|npm_|hf_|AKIA|ASIA|AIza|ya29\.|shpat_|SG\.)[A-Za-z0-9_.-]{8,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_.-]{4,}/g,
  /\[REDACTED[^\]]*\]/gi,
  /(?<=:\/\/)[^\s/:@]+:[^\s/@]+(?=@)/g,
  /\bBearer\s+\S{8,}/gi,
  /(?<![\p{L}\d])(?:passwor[td]|passphrase|token|api[-_ ]?key|secret|geheimnis|pin|kennwort|zugangscode|schlüssel)\s*(?:ist|lautet|is|heisst|heißt|=|:)\s*["'«„`]?(?=\S*[\d!$%&*#@+])\S{4,}/giu,
  /(?<![\p{L}\d])[\w-]*(?:passwor[td]|passphrase|token|api[-_]?key|secret|kennwort)\s*[=:]\s*["'«„`]?\S{6,}/giu,
]
// Passwords told in a sentence: «das Passwort für den Server ist …», «Kennwort vom Router: …», «Login mit admin / …».
// Eselsohr tells them by the same patterns.
const KEY = '(?:passwor[td]|passphrase|kennwort|zugangscode|(?<![\\p{L}\\d])(?:pw|pwd|token(?!\\s+(?:limit|budget))|api[-_ ]?key|secret|geheimnis|schlüssel))(?![\\p{L}\\d])'
/** Up to five words between the key word and its value, a host or an address among them; a full stop at a word's end ends the sentence. */
const BETWEEN = '(?:[\\s,]+(?:https?://)?[^\\s:=,;!?]{0,60}[^\\s:=,;!?.]){0,5}?'
const FILL = '(?:jetzt|neu|nun|heute|ab|immer|noch|weiterhin|aktuell|momentan|derzeit|also|einfach|now)(?![\\p{L}\\d])'
const MARK = '["\'«„“»`*_]*'
/** Four characters or more with a digit, or with a sign inside: a mark at the end of a sentence is none. */
const VALUE = '(?!\\/\\/)(?=\\S*\\d|\\S*[!$%&#@+?][\\p{L}\\d])\\S{4,}'
const LOGIN = '(?<![\\p{L}\\d])(?:login|log(?:ge?)?|einlogg\\p{L}*|anmeld\\p{L}*|melde|sign|zugang|zugangsdaten|credentials)(?![\\p{L}\\d])'
/** What stands before the value is kept, so the line still says what it was about. */
const told = (before: string, value: string) => new RegExp(`(${before})(${value})`, 'giu')
const TOLD = [
  // The name of a variable, such as STRIPE_KEY_2, is no value.
  told(`${KEY}${BETWEEN}[\\s,]*(?:(?<=\\s)(?:ist|is|heisst|heißt|lautet)(?:\\s+${FILL}){0,3}\\s*[:=]?|[:=])\\s*${MARK}`, `(?![A-Z\\d]+(?:_[A-Z\\d]+)+(?![\\p{L}\\d]))${VALUE}`),
  told(`${KEY}${BETWEEN}[\\s,]+lautet(?:\\s+${FILL}){0,3}\\s*[:=]?\\s*${MARK}`, `(?!(?:${FILL}|anders|gleich|nicht|niemals|wie|folgendermassen)(?![\\p{L}\\d]))[^\\s:]{4,}`),
  // «Nutze das Passwort Katze99!x»: nothing in between, so only what mixes letters, digits and signs.
  told(`(?:passwor[td]|passphrase|kennwort|(?<![\\p{L}\\d])pwd?)(?:\\s*[→–]|\\s+-)?\\s+(?:${FILL}\\s+){0,3}${MARK}`, '(?=\\S*\\p{L})(?=\\S*\\d)(?=\\S*[!$%&#@+?*])\\S{6,}'),
  /((?<![\p{L}\d])(?:PIN|(?:[Dd]ie|[Mm]eine|[Dd]eine) Pin)(?:\s+[\p{L}\d-]+){0,5}?\s*(?:\s(?:ist|lautet|is)\s*:?|:)\s*)(\d{4,})/gu,
  // User and password with a slash between, only where the sentence speaks of a login.
  told(`${LOGIN}${BETWEEN}(?:\\s*:)?\\s*[^\\s/]+\\s+/\\s+${MARK}`, VALUE),
  told(`${LOGIN}(?:${BETWEEN}\\s+(?:mit|with|als|as)|\\s*:)\\s*[^\\s/]+/(?=[^\\s/]+(?:\\s|$))${MARK}`, VALUE),
]

/** Long runs of mixed letters and digits are keys far more often than words. */
function isKeyLike(word: string): boolean {
  const digits = word.match(/\d/g)?.length ?? 0
  if (!/[a-z]/i.test(word) || digits < 3 || word.includes('.')) return false
  if (!word.includes('/')) return word.length >= 20
  return word.length >= 32 && /[a-z]/.test(word) && /[A-Z]/.test(word) && word.split('/').length <= 4 && !word.startsWith('/')
}

/** A line without the passwords it tells. The marks after a value stay with the sentence, and a number of tokens is no secret. */
const tellsNothing = (line: string) => TOLD.reduce((t, re) => t.replace(re, (all, before: string, value: string) => (/^token/i.test(before) && /^[\d.,'’]+k?[^\p{L}\d]*$/iu.test(value)) ? all : `${before}${GONE}${/[,.;:)»”"'*_`]*$/.exec(value)?.[0] ?? ''}`), line)

export function scrub(text: string): string {
  let t = text
  for (const re of SECRETS) t = t.replace(re, GONE)
  // Line by line: a sentence does not go on in the next one.
  t = t.split('\n').map(tellsNothing).join('\n')
  return t.replace(/[A-Za-z0-9_+=./-]{20,}/g, word => (isKeyLike(word) ? GONE : word))
}

/** One line without control, invisible or direction-changing characters. Anything but a string is ''. */
export function clean(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  const t = value
    .replace(/[\s\u0085\u2028\u2029]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufff9-\ufffd]/g, '')
    .trim()
  return shorten(t, max)
}

/** Cuts at a word where one is near, and says so with an ellipsis. */
export function shorten(text: string, max: number): string {
  const all = [...text]
  if (all.length <= max) return text
  const cut = all.slice(0, max - 1).join('')
  const space = cut.lastIndexOf(' ')
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`
}

/** Words without Markdown marks. */
export function plain(text: string): string {
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|\s)[*_](\S[^*_]*)[*_](?=[\s.,;:!?]|$)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim()
}

/** A short stable name for a text (FNV-1a). */
export function hashOf(text: string): string {
  let h = 0x811c9dc5
  for (const c of text) h = Math.imul(h ^ (c.codePointAt(0) as number), 0x01000193) >>> 0
  return h.toString(36)
}
