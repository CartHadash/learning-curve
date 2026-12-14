/**
 * The knowledge graph: short claims he has learned (propositions), the reasoning steps that join
 * them (chains: premises → conclusion), and where each came from. It holds ideas, never scores.
 */

export interface Proposition {
  id: number
  /** A short heading, 1–4 words (graph conciseness 2026-12-03); null until named. */
  name?: string | null
  text: string
  createdAt: string
  updatedAt: string
  /** One short example of the concept (knowledge graph design 2026-12-02); null when none. */
  example?: string | null
  /** Its area (colour and cloud); null for "Unsorted". */
  areaId?: number | null
  /** A narrower label, like "numpy"; null when none. */
  tag?: string | null
}

/** A concept a lesson pointed towards but didn't teach: a hollow dot until he learns it. */
export interface NextIdea {
  id: number
  /** A short heading; null until named. */
  name?: string | null
  text: string
  areaId: number | null
  tag: string | null
  /** The ideas it builds on (only ones still in the graph). */
  after: number[]
}

/** A broad area of the graph, with its colour and how many ideas it holds. */
export interface Area {
  id: number
  name: string
  colour: string
  count: number
}

export interface Chain {
  id: number
  premiseIds: number[]
  conclusionId: number
  note: string | null
}

export type SourceKind = 'session' | 'file'

export interface Source {
  kind: SourceKind
  sourceId: string
}

/** Where an idea came from, with a readable label (the lesson title or file name). */
export interface Provenance extends Source {
  label: string
}

/** One extraction of ideas from a lesson or file. */
export interface GraphRun extends Source {
  status: 'running' | 'done' | 'failed'
  added: number
  reused: number
  error: string | null
  ranAt: string
  /** For a lesson: the last message seq it covered (null when not recorded). */
  upto?: number | null
}

/** One idea as the graph view draws it: `group` is its first source's key ("session:<id>",
 * "file:<id>") or "none"; `sources` lists every source key. */
export interface MapIdea {
  id: number
  /** Its short heading, shown whole as the dot's label; null until named. */
  name?: string | null
  text: string
  group: string
  sources: string[]
  /** Its area's id as a string, or '' for "Unsorted" (knowledge graph design 2026-12-02). */
  areaId?: string
  /** Its tag, like "numpy". */
  tag?: string | null
  /** Clearly overdue for review: drawn faint. */
  dim?: boolean
  /** Its subject (from the lessons it came from), or null for "Other". Filled by the main process. */
  subjectId?: string | null
  /** Past its review day (part 4). */
  fading?: boolean
  /** Its review day, YYYY-MM-DD. */
  due?: string
  /** The later of the day it was learned and its last review, YYYY-MM-DD (living graph design
   * 2026-12-04): what its glow's freshness is read from. */
  active?: string
  /** Learned since he last opened the graph: it lands with a splash, once. */
  fresh?: boolean
}

/** A subject as the graph draws it: id '' is "Other" (no colour of its own). */
export interface MapSubject {
  id: string
  name: string
  colour: string
  count: number
}

/** The graph as drawn: the newest ideas (up to a cap), the arrows between drawn ideas, and the
 * groups by size. `total` counts every idea, drawn or not. */
export interface GraphMapData {
  ideas: MapIdea[]
  links: Array<{ source: number; target: number }>
  groups: Array<{ key: string; label: string; count: number }>
  total: number
  /** Steps with two or more drawn premises, drawn as lines meeting at a point and one arrow out.
   * Only drawn ideas appear in them; a step with fewer than two drawn premises is a plain link. */
  chains?: Array<{ id: number; premises: number[]; conclusion: number }>
  /** The subjects of the drawn ideas, biggest first, "Other" last (empty before part 3 data). */
  subjects?: MapSubject[]
  /** The areas of the drawn ideas, biggest first, "Unsorted" (id '') last. When present the
   * graph is grouped and coloured by area (knowledge graph design 2026-12-02). */
  areas?: MapSubject[]
  /** Suggested next ideas, drawn as hollow dots (knowledge graph design 2026-12-02). */
  next?: NextIdea[]
}

/** One idea as the Chains tab shows it. */
export interface ChainIdea {
  id: number
  name: string | null
  text: string
}

/** A lesson or file in the Chains tab: its reasoning chains and the ideas in no chain. */
export interface ChainSource {
  /** "session:<id>" | "file:<id>" */
  key: string
  /** The lesson's title or the file's name. */
  label: string
  /** ISO date of its newest idea. */
  newest: string
  /** Ideas whose first source is this one. */
  ideas: number
  chains: Array<{ id: number; premises: ChainIdea[]; conclusion: ChainIdea; note: string | null }>
  /** Its ideas that are in no chain. */
  alone: ChainIdea[]
}
