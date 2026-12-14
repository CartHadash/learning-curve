/** IPC for the knowledge graph (ideas, chains, the map, tidying, extraction runs). */
import { fadingBySubject } from '../../core/today/countdown'
import type { ReviewsRepo } from '../db/reviews-repo'
import { localToday } from '../today/today-ipc'
import { graphMapWithAreas, graphMapWithSubjects } from './graph-map'
import { ipcMain } from 'electron'
import type { SessionsRepo } from '../db/sessions-repo'
import type { GraphRepo } from '../db/graph-repo'
import type { GraphExtractor } from '../engine/graph-extractor'
import type { GraphTidier } from '../engine/graph-tidier'
import { parseTidy } from '../../core/graph/tidy'
import { editedName } from '../../core/graph/naming'
import type { Proposition } from '../../core/graph/types'
import type { IdeaListItem } from '../../shared/ipc'
import type { SubjectsRepo } from '../db/subjects-repo'
import { type Channel, type Req, type Res } from '../../shared/ipc'
import { tMain } from '../language/i18n'

/** Registers a typed handler for one channel. Errors reach the window as rejected promises. */
function handle<C extends Channel>(
  channel: C,
  fn: (payload: Req<C>) => Res<C> | Promise<Res<C>>
): void {
  ipcMain.handle(channel, (_event, payload: Req<C>) => fn(payload))
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

const IDEA_PAGE = 50

/** The knowledge graph: browse, search, correct and delete ideas, and retry failed extractions. */
export function registerGraphHandlers(
  graph: GraphRepo,
  extractor: GraphExtractor,
  withSubjects?: { subjects: SubjectsRepo; sessions: SessionsRepo; reviews?: ReviewsRepo },
  tidier?: GraphTidier,
  seenAt?: () => string | null
): void {
  const withSources = (p: Proposition): IdeaListItem => ({ ...p, from: graph.provenance(p.id) })
  const id = (v: unknown): number => {
    if (typeof v !== 'number' || !Number.isInteger(v))
      throw new Error(tMain('main.app.graph.missing_idea'))
    return v
  }

  handle('graph:list', (p) => {
    if (!isObject(p) || typeof p.offset !== 'number')
      throw new Error(tMain('main.app.graph.missing_page'))
    const offset = Math.max(0, Math.trunc(p.offset))
    if (typeof p.sourceId === 'string') {
      const all = graph.fromSource('session', p.sourceId)
      return { items: all.slice(offset, offset + IDEA_PAGE).map(withSources), total: all.length }
    }
    const query = typeof p.query === 'string' ? p.query.slice(0, 200) : undefined
    const page = graph.list(offset, IDEA_PAGE, query)
    return { items: page.items.map(withSources), total: page.total }
  })

  handle('graph:chains', () => graph.chainsBySource())
  handle('graph:idea', (p) => {
    const idea = graph.get(id(isObject(p) ? p.id : undefined))
    if (!idea) return null
    const get = (i: number): Proposition => graph.get(i)!
    return {
      idea,
      areaName: graph.areas().find((a) => a.id === idea.areaId)?.name ?? null,
      from: graph.provenance(idea.id),
      chains: graph.chainsFor(idea.id).map((c) => ({
        id: c.id,
        premises: c.premiseIds.map(get),
        conclusion: get(c.conclusionId),
        note: c.note
      }))
    }
  })

  handle('graph:update', (p) => {
    if (!isObject(p) || typeof p.text !== 'string')
      throw new Error(tMain('main.app.graph.missing_idea'))
    const text = p.text.replace(/\s+/g, ' ').trim()
    if (text.length < 8 || text.length > 280) throw new Error(tMain('main.app.graph.idea_length'))
    const target = id(p.id)
    const same = graph.findSame(text)
    if (same !== null && same !== target) throw new Error(tMain('main.app.graph.idea_exists'))
    // Checked before anything is written, so a name that is too long changes nothing.
    const name = typeof p.name === 'string' ? editedName(p.name, tMain) : undefined
    const updated = graph.updateProposition(target, text)
    if (name === undefined) return updated
    graph.setName(target, name)
    return { ...updated, name }
  })

  handle('graph:delete', (p) => graph.deleteProposition(id(isObject(p) ? p.id : undefined)))
  handle('graph:runs', () => graph.runs(20))
  handle('graph:earlier', () => extractor.earlierLessons())
  handle('graph:add-earlier', () => {
    // Runs in the background; each lesson reports itself through 'graph' updates.
    void extractor.addEarlierLessons().catch(() => undefined)
  })
  handle('graph:add-file', (p) => {
    const fileId = isObject(p) ? p.fileId : undefined
    if (typeof fileId !== 'number' || !Number.isInteger(fileId))
      throw new Error(tMain('main.app.ipc.missing_file'))
    return extractor.addFile(fileId)
  })
  handle('graph:map', () =>
    graphMapWithAreas({
      graph,
      reviews: withSubjects?.reviews,
      today: localToday(),
      seenAt: seenAt?.()
    })
  )
  handle('graph:tidy-preview', () => {
    if (!tidier) throw new Error(tMain('main.app.graph.tidy_unavailable'))
    return tidier.preview()
  })
  handle('graph:tidy-apply', (p) => {
    // The preview comes back from the window, so it is checked again as if Claude had sent it.
    const concepts = isObject(p) ? p.concepts : undefined
    const all = new Set(graph.allIdeas().map((i) => i.id))
    const checked = parseTidy(JSON.stringify({ concepts }), all, tMain)
    if (!checked.ok) throw new Error(checked.error)
    const result = graph.applyTidy(checked.value)
    graph.markTidyDone()
    return result
  })
  handle('graph:tidy-available', () => !graph.tidyDone())
  handle('graph:area-rename', (p) => {
    if (!isObject(p) || typeof p.name !== 'string')
      throw new Error(tMain('main.app.graph.missing_area_name'))
    graph.renameArea(id(p.id), p.name)
  })
  handle('graph:next-dismiss', (p) => graph.dismissNext(id(isObject(p) ? p.id : undefined)))
  handle('countdown:fading', () =>
    withSubjects
      ? fadingBySubject(graphMapWithSubjects({ graph, ...withSubjects, today: localToday() }).ideas)
      : {}
  )
  handle('graph:auto', (p) => {
    if (isObject(p) && typeof p.on === 'boolean') graph.setAutoExtract(p.on)
    return graph.autoExtract()
  })
  handle('graph:retry', async (p) => {
    if (!isObject(p) || typeof p.sourceId !== 'string')
      throw new Error(tMain('main.app.graph.missing_source'))
    if (p.kind === 'session') return extractor.extractSession(p.sourceId)
    const fileId = Number(p.sourceId)
    if (!Number.isInteger(fileId)) throw new Error(tMain('main.app.graph.missing_source'))
    return (await extractor.addFile(fileId)).run
  })
}
