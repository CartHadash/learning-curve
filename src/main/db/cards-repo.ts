import type { Db } from './connection'
import type { CardIdea } from '../../core/flashcards/cards'

type Row = Record<string, unknown>

/** Each idea's flashcard question (feedback round design §7.2). */
export class CardsRepo {
  constructor(private readonly db: Db) {}

  /** Ideas with no cue that have not been offered yet, oldest first (created_at, then id). */
  uncued(limit: number): Array<{ id: number; name: string | null; text: string }> {
    return (
      this.db
        .prepare(
          `SELECT id, name, text FROM propositions
            WHERE cue IS NULL AND cue_tried_at IS NULL
            ORDER BY created_at, id LIMIT ?`
        )
        .all(Math.max(0, Math.floor(limit))) as Row[]
    ).map((r) => ({
      id: r.id as number,
      name: (r.name as string | null) ?? null,
      text: r.text as string
    }))
  }

  /** Writes cues; ids that no longer exist are ignored. */
  setCues(cues: ReadonlyMap<number, string>): void {
    const write = this.db.prepare('UPDATE propositions SET cue = ? WHERE id = ?')
    for (const [id, cue] of cues) write.run(cue, id)
  }

  markCueTried(ids: readonly number[], at: string = new Date().toISOString()): void {
    const mark = this.db.prepare('UPDATE propositions SET cue_tried_at = ? WHERE id = ?')
    for (const id of ids) mark.run(at, id)
  }

  ideas(ids: readonly number[]): Map<number, CardIdea> {
    const out = new Map<number, CardIdea>()
    const get = this.db.prepare(
      'SELECT id, cue, name, text, example FROM propositions WHERE id = ?'
    )
    for (const id of new Set(ids)) {
      const r = get.get(id) as Row | undefined
      if (!r) continue
      out.set(id, {
        id,
        cue: (r.cue as string | null) ?? null,
        name: (r.name as string | null) ?? null,
        text: r.text as string,
        example: (r.example as string | null) ?? null
      })
    }
    return out
  }
}
