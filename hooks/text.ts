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

/** Long runs of mixed letters and digits are keys far more often than words. */
function isKeyLike(word: string): boolean {
  const digits = word.match(/\d/g)?.length ?? 0
  if (!/[a-z]/i.test(word) || digits < 3 || word.includes('.')) return false
  if (!word.includes('/')) return word.length >= 20
  return word.length >= 32 && /[a-z]/.test(word) && /[A-Z]/.test(word) && word.split('/').length <= 4 && !word.startsWith('/')
}

export function scrub(text: string): string {
  let t = text
  for (const re of SECRETS) t = t.replace(re, GONE)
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
