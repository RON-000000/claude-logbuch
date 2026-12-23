import type { Outfit } from './figure'

/** Who keeps the book where nobody has a favorite. */
export const KEEPER: Outfit = { tone: 'enzian', hat: 'keiner', face: 'brille', sky: 'keiner' }
export const LABELS = {
  view: 'Ansehen', close: 'Schliessen', earlier: '‹ Früher', later: 'Später ›', day: 'Zum Tag', loose: 'Offenes',
  sum: 'Zusammenfassen', again: 'Neu zusammenfassen', summing: 'Fasst zusammen …', copy: 'Kopieren', reload: 'Neu laden', go: 'Weitermachen',
} as const
export const ALT = 'Eine Krabbe liest im Logbuch'
export const COPY_FAILED = {
  'no-surface': 'Hier gibt es keinen Bildschirm zum Kopieren.', 'no-clipboard': 'Die Zwischenablage war nicht erreichbar.',
  unanswered: 'Ob es geklappt hat, ist unklar. Schau in die Zwischenablage.', refused: 'Das Kopieren wurde abgelehnt.',
} as const
