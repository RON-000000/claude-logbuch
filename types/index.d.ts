/** Something left to do: a point the answer named, or the question it closed with. The id is a hash of the text. */
export type Point = { id: string; text: string; kind: 'punkt' | 'frage'; isDone: boolean }
/** One task of a session. Times are minutes of the local day; `at` is the moment of the last turn that went into it. */
export type Entry = { id: string; project: string; title: string; from: number; to: number; at: number; done: string[]; files: string[]; hasMoreFiles: boolean; commits: string[]; open: Point[] }
/** An entry with the file it stands in. */
export type Kept = Entry & { day: string; session: string }
export type Place = { day: string; session: string; entry: string }
/** An open point as the list over several days shows it; the same words in the same project count once. */
export type Loose = Point & { project: string; day: string; places: Place[] }
/** What the running turn did so far. */
export type Tally = { prompt: string; files: string[]; commits: string[]; hasWorked: boolean }
export type Desk = { view: 'tag' | 'offen'; day: string; today: string; days: string[]; entries: Kept[]; loose: Loose[]; summary: { text: string; isOld: boolean } | null; isWriting: boolean; note: string }
export type Evening = { day: string; until: number; done: number; open: number }

declare module 'claude-code' {
  interface PluginState {
    logbuch: { tally: Shaped<Tally>; desk: Shaped<Desk>; evening: Shaped<Evening | null>; title: string; favorite: string }
  }
}
