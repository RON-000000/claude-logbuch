/** Something left to do: a point the answer named, or the question it closed with. The id is a hash of the text. `isDropped`: done because a later list left it out, not by a tick. `isKept`: opened again by the person, so no list ticks it. */
export type Point = { id: string; text: string; kind: 'punkt' | 'frage'; isDone: boolean; isDropped?: true; isKept?: true }
/** One task of a session. Times are minutes of the local day; `at` is the moment of the last turn that went into it. `isForeign`: not asked for by the person, but by a schedule or another session. */
export type Entry = { id: string; project: string; title: string; from: number; to: number; at: number; done: string[]; files: string[]; hasMoreFiles: boolean; commits: string[]; open: Point[]; isForeign?: true }
/** An entry with the file it stands in. */
export type Kept = Entry & { day: string; session: string }
export type Place = { day: string; session: string; entry: string }
/** An open point as the list over several days shows it; the same words in the same project count once. */
export type Loose = Point & { project: string; day: string; places: Place[] }
/** What the running turn did so far. */
export type Tally = { prompt: string; source: '' | 'selbst' | 'folge' | 'fremd'; files: string[]; folders: string[]; commits: string[]; hasWorked: boolean }
export type Desk = { view: 'tag' | 'offen'; day: string; today: string; days: string[]; entries: Kept[]; loose: Loose[]; summary: { text: string; isOld: boolean } | null; isWriting: boolean; note: string; here: string }
export type Evening = { day: string; until: number; done: number; open: number }

declare module 'claude-code' {
  interface PluginState {
    logbuch: { tally: Shaped<Tally>; desk: Shaped<Desk>; evening: Shaped<Evening | null>; title: string; favorite: string }
  }
}
