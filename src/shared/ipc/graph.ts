/** IPC channels for the knowledge graph, reviews and flashcards. Combined into IpcContract in ../ipc.ts. */
import type { TidyConcept, TidyPreview } from '../../core/graph/tidy'
import type { GraphViewSettings } from '../../core/graph/view-settings'
import type { FlashCard, Grade } from '../../core/flashcards/cards'
import type {
  ChainSource,
  GraphMapData,
  GraphRun,
  Proposition,
  SourceKind
} from '../../core/graph/types'
import type { Session } from '../../core/types'

import type { IdeaDetail, IdeaListItem } from '../ipc'

export interface GraphChannels {
  /** Fading ideas by subject id, for the exam countdown (study tools design §7). */
  'countdown:fading': { req: void; res: Record<string, Array<{ id: number; text: string }>> }
  /** One page (50) of his ideas, newest first or matching a search, optionally from one lesson. */
  'graph:list': {
    req: { offset: number; query?: string; sourceId?: string }
    res: { items: IdeaListItem[]; total: number }
  }
  /** Lessons and files with their reasoning chains and unchained ideas (the Chains tab). */
  'graph:chains': { req: void; res: ChainSource[] }
  'graph:idea': { req: { id: number }; res: IdeaDetail | null }
  'graph:update': { req: { id: number; text: string; name?: string }; res: Proposition }
  'graph:delete': { req: { id: number }; res: void }
  'graph:runs': { req: void; res: GraphRun[] }
  'graph:retry': { req: { kind: SourceKind; sourceId: string }; res: GraphRun }
  /** Reads (no `on`) or sets whether lessons add their ideas automatically. */
  'graph:auto': { req: { on?: boolean }; res: boolean }
  /** How many earlier lessons are not in his graph yet. */
  'graph:earlier': { req: void; res: number }
  /** Adds them, one Haiku call each; progress arrives as 'graph' updates. */
  'graph:add-earlier': { req: void; res: void }
  /** Adds a library file's ideas to his graph. */
  'graph:add-file': {
    req: { fileId: number }
    res: { run: GraphRun; skippedPages: number; already: boolean }
  }
  /** His most recent ideas (up to 40) and their chain neighbours, at most 60, for home. */
  /** The whole graph (newest 400 ideas) for the graph view. */
  'graph:map': { req: void; res: GraphMapData }
  /** The graph view's look and physics settings. */
  'graph:view-get': { req: void; res: GraphViewSettings }
  /** Merges, snaps to the ladders and stores a change; `{}` returns the current settings. */
  'graph:view-set': { req: Partial<GraphViewSettings>; res: GraphViewSettings }
  /** Where he dragged dots to (idea id to world position); they stay put when the map settles. */
  'graph:pins-get': { req: void; res: Record<string, { x: number; y: number }> }
  /** Pins one dot (finite numbers only, at most 2000 kept) or, with `clear`, lets them all go. */
  'graph:pins-set': { req: { id: number; x: number; y: number } | { clear: true }; res: void }
  /** Asks Claude how the graph would fold into concepts; changes nothing. */
  'graph:tidy-preview': { req: void; res: TidyPreview }
  /** Applies a tidy-up preview he accepted. */
  'graph:tidy-apply': { req: { concepts: TidyConcept[] }; res: { before: number; after: number } }
  /** Whether Tidy up is still offered: only until one tidy-up with section-sized concepts. */
  'graph:tidy-available': { req: void; res: boolean }
  /** Renames an area; renaming it to another area's name merges the two. */
  'graph:area-rename': { req: { id: number; name: string }; res: void }
  /** Hides a suggested next idea for good ("Not interested"). */
  'graph:next-dismiss': { req: { id: number }; res: void }
  /** Fading ideas (final-version design §8): how many, and about how long a review takes. */
  'review:status': { req: void; res: { count: number; minutes: number } }
  /** Starts a review of the most overdue ideas, or of the given ones; the caller starts the turn. */
  'review:start': { req: { ids?: number[] }; res: Session }
  /** Flashcards: the given ideas, or the fading ones, as cards (at most 20). */
  'cards:list': { req: { ids?: number[] }; res: FlashCard[] }
  /** Grades a card and reschedules its idea; null when the idea is gone. */
  'cards:grade': { req: { id: number; grade: Grade }; res: { due: string } | null }
  /** He has opened the graph: ideas learned before now are no longer new. */
  'graph:seen': { req: void; res: void }
}
