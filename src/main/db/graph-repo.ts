import { basename } from 'node:path'
import type { Db } from './connection'
import { cleanNote, normaliseClaim } from '../../core/graph/extraction'
import { displayTitle } from '../../core/lesson/lesson-name'
import type { ExtractionResult } from '../../core/graph/extraction'
import type { TidyConcept } from '../../core/graph/tidy'
import { AREA_PALETTE, areaKey, cleanTag, nextColour } from '../../core/graph/areas'
import { dueOf, FIRST_DAYS } from '../../core/review/schedule'
import type {
  Area,
  Chain,
  ChainSource,
  GraphMapData,
  GraphRun,
  MapIdea,
  NextIdea,
  Proposition,
  Provenance,
  Source,
  SourceKind
} from '../../core/graph/types'
import { tMain } from '../language/i18n'
import { localDate } from '../../core/common/dates'

type Row = Record<string, unknown>

const AUTO_KEY = 'graph_auto'
const SINCE_KEY = 'graph_since'
/** Set once the tidy-up with section-sized concepts has been applied (small fixes 2026-12-03). */
const TIDY_DONE_KEY = 'graph_tidy_v2_done'
/** Set once the ideas already in the graph have been named (graph conciseness 2026-12-03). */
const NAMES_DONE_KEY = 'graph_names_v1_done'
const now = (): string => new Date().toISOString()

/** A source's label: a lesson's sidebar name (graph conciseness 2026-12-03) or a file's name. */
function sourceLabel(r: Row): string {
  if (typeof r.title === 'string')
    return displayTitle({ title: r.title, shortTitle: r.short_title as string | null })
  if (r.path) return basename(r.path as string)
  return r.kind === 'file'
    ? tMain('main.data.graph.source_file')
    : tMain('main.data.graph.source_lesson')
}

const toProposition = (r: Row): Proposition => ({
  id: r.id as number,
  name: (r.name as string | null | undefined) ?? null,
  text: r.text as string,
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string,
  example: (r.example as string | null | undefined) ?? null,
  areaId: (r.area_id as number | null | undefined) ?? null,
  tag: (r.tag as string | null | undefined) ?? null
})

/**
 * Words joined with OR for the word index, so a long query (a lesson goal plus its plan) still
 * finds ideas sharing only some of its words; bm25 then ranks those sharing the most first.
 */
function anyWordQuery(text: string): string | null {
  const words = [
    ...new Set((text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []).filter((w) => !COMMON.has(w)))
  ].slice(0, 60)
  return words.length ? words.map((w) => `"${w}"`).join(' OR ') : null
}

/** Words too common to say anything about which ideas match. */
const COMMON = new Set(
  'the and for are but not you all any can had her was one our out his has how its may new now see two way who did get let put say she too use that with have this will your from they been more when were what into than then them some only also which their there these those would could should about where while is it of to in on at by an be as or if so we he do no up my me us a'.split(
    ' '
  )
)

/** All reads and writes for the knowledge graph. */
export class GraphRepo {
  constructor(private readonly db: Db) {}

  /** Adds an idea, or finds the same idea already stored; either way records where it came from. */
  addProposition(text: string, source: Source): { id: number; created: boolean } {
    const clean = text.replace(/\s+/g, ' ').trim()
    const norm = normaliseClaim(clean)
    const t = now()
    const existing = this.db.prepare('SELECT id FROM propositions WHERE norm = ?').get(norm) as
      Row | undefined
    let id: number
    let created = false
    if (existing) id = existing.id as number
    else {
      const r = this.db
        .prepare(
          'INSERT INTO propositions (text, norm, created_at, updated_at) VALUES (?, ?, ?, ?)'
        )
        .run(clean, norm, t, t)
      id = Number(r.lastInsertRowid)
      created = true
    }
    this.addSource(id, source)
    return { id, created }
  }

  /** Records one more place an existing idea came from. */
  addSource(id: number, source: Source): void {
    this.db
      .prepare(
        'INSERT OR IGNORE INTO provenance (proposition_id, kind, source_id, added_at) VALUES (?, ?, ?, ?)'
      )
      .run(id, source.kind, source.sourceId, now())
  }

  has(id: number): boolean {
    return !!this.db.prepare('SELECT 1 FROM propositions WHERE id = ?').get(id)
  }

  /** A reasoning step; null if an idea is missing or the conclusion is one of its own premises. */
  addChain(
    premiseIds: number[],
    conclusionId: number,
    note: string | null,
    source: Source
  ): Chain | null {
    void source // chains are traced through their propositions' sources
    const premises = [...new Set(premiseIds)]
    if (!premises.length || premises.includes(conclusionId)) return null
    if (![...premises, conclusionId].every((id) => this.has(id))) return null
    // The same step (same conclusion, same premises in any order) is stored once.
    const same = this.chainsFor(conclusionId).find(
      (c) =>
        c.conclusionId === conclusionId &&
        c.premiseIds.length === premises.length &&
        premises.every((p) => c.premiseIds.includes(p))
    )
    if (same) return same
    const r = this.db
      .prepare('INSERT INTO chains (conclusion_id, note, created_at) VALUES (?, ?, ?)')
      .run(conclusionId, note, now())
    const id = Number(r.lastInsertRowid)
    const add = this.db.prepare(
      'INSERT INTO chain_premises (chain_id, proposition_id, position) VALUES (?, ?, ?)'
    )
    premises.forEach((p, i) => add.run(id, p, i))
    return { id, premiseIds: premises, conclusionId, note }
  }

  /**
   * Adds one extraction's ideas and chains in a single transaction, so a failure leaves nothing
   * half-added. Ideas he deleted are skipped, and chains that lose a part because of that go too.
   */
  merge(result: ExtractionResult, source: Source): { added: number; reused: number } {
    const ids = new Map<string, number>()
    let added = 0
    let reused = 0
    this.db.exec('BEGIN')
    try {
      for (const p of result.propositions) {
        if (this.isTombstoned(p.text)) continue
        const r = this.addProposition(p.text, source)
        ids.set(p.key, r.id)
        if (r.created) {
          added++
          this.setIdeaFields(r.id, {
            example: p.example ?? null,
            areaId: this.ensureArea(p.area),
            tag: cleanTag(p.tag)
          })
          if (p.name) this.setName(r.id, p.name)
        } else {
          reused++
          this.fillExample(r.id, p.example)
          this.fillName(r.id, p.name)
        }
      }
      for (const r of result.reuse) {
        if (!this.has(r.id)) continue
        this.addSource(r.id, source)
        this.fillExample(r.id, r.example)
        this.fillName(r.id, r.name)
        ids.set(r.key, r.id)
        reused++
      }
      for (const c of result.chains) {
        const premises = c.premises.map((k) => ids.get(k))
        const conclusion = ids.get(c.conclusion)
        if (conclusion === undefined || premises.some((p) => p === undefined)) continue
        this.addChain(premises as number[], conclusion, c.note ?? null, source)
      }
      for (const n of result.next ?? []) {
        const after = n.after.map((k) => ids.get(k)).filter((x): x is number => x !== undefined)
        this.addNextIdea(
          {
            name: n.name ?? null,
            text: n.text,
            areaId: this.ensureArea(n.area),
            tag: cleanTag(n.tag),
            after
          },
          source
        )
      }
      for (const id of result.learnedNext ?? [])
        this.db.prepare('DELETE FROM next_ideas WHERE id = ?').run(id)
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
    return { added, reused }
  }

  /** Gives an idea an example when it has none yet. */
  private fillExample(id: number, example: string | undefined): void {
    if (!example) return
    this.db
      .prepare(
        "UPDATE propositions SET example = ? WHERE id = ? AND (example IS NULL OR example = '')"
      )
      .run(example, id)
  }

  /** Gives an idea a name when it has none yet. */
  private fillName(id: number, name: string | undefined): void {
    if (!name) return
    this.db
      .prepare("UPDATE propositions SET name = ? WHERE id = ? AND (name IS NULL OR name = '')")
      .run(name, id)
  }

  /**
   * Names an idea (its short heading); null clears it. Either way it counts as named on purpose,
   * so the namer never offers it again: a name he cleared stays cleared.
   */
  setName(id: number, name: string | null): void {
    this.db
      .prepare(
        'UPDATE propositions SET name = ?, name_tried_at = COALESCE(name_tried_at, ?) WHERE id = ?'
      )
      .run(name, now(), id)
  }

  /** Names a suggested next idea. */
  setNextName(id: number, name: string): void {
    this.db.prepare('UPDATE next_ideas SET name = ? WHERE id = ?').run(name, id)
  }

  /** Changes a chain's note (null for none). */
  setChainNote(id: number, note: string | null): void {
    this.db.prepare('UPDATE chains SET note = ? WHERE id = ?').run(note, id)
  }

  /** Ideas and suggested next ideas with no name that haven't been offered for naming yet. */
  unnamed(): { ideas: Proposition[]; next: NextIdea[] } {
    const untried = (table: string): Set<number> =>
      new Set(
        (
          this.db
            .prepare(
              `SELECT id FROM ${table} WHERE (name IS NULL OR name = '') AND name_tried_at IS NULL`
            )
            .all() as Row[]
        ).map((r) => r.id as number)
      )
    const ideas = untried('propositions')
    const next = untried('next_ideas')
    return {
      ideas: this.allIdeas().filter((p) => ideas.has(p.id)),
      next: this.nextIdeas(1000).filter((n) => next.has(n.id))
    }
  }

  /** Records that these were offered for naming, so a name that was refused isn't asked again. */
  markNameTried(ideas: number[], next: number[]): void {
    const at = now()
    const mark = (table: string, ids: number[]): void => {
      const q = this.db.prepare(`UPDATE ${table} SET name_tried_at = ? WHERE id = ?`)
      for (const id of ids) q.run(at, id)
    }
    mark('propositions', ideas)
    mark('next_ideas', next)
  }

  /** Chains whose note is longer than a short phrase (MAX_NOTE / MAX_NOTE_WORDS). */
  longNotes(): Chain[] {
    const rows = this.db
      .prepare("SELECT id, conclusion_id, note FROM chains WHERE note IS NOT NULL AND note != ''")
      .all() as Row[]
    const premises = this.db.prepare(
      'SELECT proposition_id FROM chain_premises WHERE chain_id = ? ORDER BY position'
    )
    return rows
      .filter((r) => !cleanNote(r.note as string))
      .map((r) => ({
        id: r.id as number,
        conclusionId: r.conclusion_id as number,
        note: r.note as string,
        premiseIds: (premises.all(r.id as number) as Row[]).map((p) => p.proposition_id as number)
      }))
  }

  /** Writes one naming reply in a single transaction. */
  applyNames(names: {
    ideas: Map<number, string>
    next: Map<number, string>
    notes: Map<number, string>
  }): void {
    this.db.exec('BEGIN')
    try {
      // Only where there is still no name: one he typed while the call ran stays.
      for (const [id, name] of names.ideas) this.fillName(id, name)
      const fillNext = this.db.prepare(
        "UPDATE next_ideas SET name = ? WHERE id = ? AND (name IS NULL OR name = '')"
      )
      for (const [id, name] of names.next) fillNext.run(name, id)
      for (const [id, note] of names.notes) this.setChainNote(id, note)
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  namesDone(): boolean {
    return !!this.db.prepare('SELECT 1 FROM settings WHERE key = ?').get(NAMES_DONE_KEY)
  }

  markNamesDone(): void {
    this.db
      .prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
      .run(NAMES_DONE_KEY, now())
  }

  /** Stores a suggested next idea, unless it is already suggested or already in the graph. */
  addNextIdea(
    n: {
      name?: string | null
      text: string
      areaId?: number | null
      tag?: string | null
      after: number[]
    },
    source: Source | null
  ): void {
    const text = n.text.replace(/\s+/g, ' ').trim()
    const norm = normaliseClaim(text)
    if (!norm || this.findSame(text) !== null) return
    this.db
      .prepare(
        `INSERT OR IGNORE INTO next_ideas (name, text, norm, area_id, tag, after, source_kind, source_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        n.name ?? null,
        text,
        norm,
        n.areaId ?? null,
        n.tag ?? null,
        JSON.stringify([...new Set(n.after)]),
        source?.kind ?? null,
        source?.sourceId ?? null,
        now()
      )
  }

  /** The newest suggested next ideas he hasn't dismissed or learned. */
  nextIdeas(limit = 8): NextIdea[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM next_ideas WHERE dismissed = 0 AND norm NOT IN (SELECT norm FROM propositions)
         ORDER BY created_at DESC, id DESC LIMIT ?`
      )
      .all(limit) as Row[]
    return rows.map((r) => {
      let after: number[] = []
      try {
        const parsed: unknown = JSON.parse(r.after as string)
        if (Array.isArray(parsed))
          after = parsed.filter((x): x is number => typeof x === 'number' && this.has(x))
      } catch {
        after = []
      }
      return {
        id: r.id as number,
        name: (r.name as string | null) ?? null,
        text: r.text as string,
        areaId: (r.area_id as number | null) ?? null,
        tag: (r.tag as string | null) ?? null,
        after
      }
    })
  }

  /**
   * Folds ideas into concepts (knowledge graph design 2026-12-02), all in one transaction. Each
   * concept keeps the first idea's id and takes over the others' sources, links and the earliest
   * review day; links inside a concept and repeated links go. The folded ideas are deleted
   * without tombstones, so lessons can still bring their concept back.
   */
  applyTidy(concepts: TidyConcept[]): { before: number; after: number } {
    const count = (): number =>
      (this.db.prepare('SELECT COUNT(*) AS n FROM propositions').get() as Row).n as number
    const before = count()
    this.db.exec('BEGIN')
    try {
      for (const c of this.joinClashes(concepts)) {
        const [keep, ...rest] = c.from
        if (!this.has(keep)) throw new Error(tMain('main.data.graph.tidy_idea_gone'))
        const others = rest.filter((id) => {
          if (!this.has(id)) throw new Error(tMain('main.data.graph.tidy_idea_gone'))
          return id !== keep
        })
        // Another idea already saying exactly this is the same concept: fold it in too.
        const same = this.findSame(c.text)
        if (same !== null && same !== keep && !others.includes(same)) others.push(same)
        for (const o of others) this.foldInto(keep, o)
        // A merged concept is broader than the kept idea's old name: it is named afresh.
        if (others.length > 0)
          this.db
            .prepare('UPDATE propositions SET name = NULL, name_tried_at = NULL WHERE id = ?')
            .run(keep)
        this.db
          .prepare('UPDATE propositions SET text = ?, norm = ?, updated_at = ? WHERE id = ?')
          .run(c.text, normaliseClaim(c.text), now(), keep)
        // What the concept doesn't say, the kept idea keeps.
        const had = this.get(keep)!
        this.setIdeaFields(keep, {
          example: c.example ?? had.example ?? null,
          areaId: c.area ? this.ensureArea(c.area) : (had.areaId ?? null),
          tag: c.tag ?? had.tag ?? null
        })
      }
      this.cleanChains()
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
    return { before, after: count() }
  }

  /**
   * Concepts that would be the same idea are joined before anything changes: two worded alike,
   * or one worded exactly like an idea that another concept takes in. The first keeps its words;
   * what it leaves blank comes from the others.
   */
  private joinClashes(concepts: TidyConcept[]): TidyConcept[] {
    const parent = concepts.map((_, i) => i)
    const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])))
    const join = (a: number, b: number): void => {
      const [x, y] = [root(a), root(b)].sort((m, n) => m - n)
      parent[y] = x
    }
    const norms = concepts.map((c) => normaliseClaim(c.text))
    const ideaNorm = new Map<number, string>()
    for (const c of concepts)
      for (const id of c.from) {
        const p = this.get(id)
        if (p) ideaNorm.set(id, normaliseClaim(p.text))
      }
    concepts.forEach((_, i) =>
      concepts.forEach((other, j) => {
        if (i === j) return
        if (norms[i] === norms[j] || other.from.some((id) => ideaNorm.get(id) === norms[i]))
          join(i, j)
      })
    )
    const groups = new Map<number, TidyConcept[]>()
    concepts.forEach((c, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), c]))
    return [...groups.values()].map(([first, ...rest]) => ({
      text: first.text,
      example: [first, ...rest].find((c) => c.example)?.example ?? null,
      area: [first, ...rest].find((c) => c.area)?.area ?? null,
      tag: [first, ...rest].find((c) => c.tag)?.tag ?? null,
      from: [...new Set([first, ...rest].flatMap((c) => c.from))]
    }))
  }

  /** Moves one idea's sources, links and review onto another, then deletes it. */
  private foldInto(keep: number, other: number): void {
    const db = this.db
    db.prepare(
      `INSERT OR IGNORE INTO provenance (proposition_id, kind, source_id, added_at)
       SELECT ?, kind, source_id, added_at FROM provenance WHERE proposition_id = ?`
    ).run(keep, other)
    db.prepare('UPDATE chain_premises SET proposition_id = ? WHERE proposition_id = ?').run(
      keep,
      other
    )
    db.prepare('UPDATE chains SET conclusion_id = ? WHERE conclusion_id = ?').run(keep, other)
    // The earlier review day wins: the cautious choice. An idea never reviewed still has its
    // first-week day, so that counts too.
    const dayOf = (id: number): { due: string; stored: boolean } => {
      const row = db.prepare('SELECT due FROM idea_reviews WHERE proposition_id = ?').get(id) as
        Row | undefined
      if (row) return { due: row.due as string, stored: true }
      return { due: dueOf({ createdAt: this.get(id)!.createdAt }, undefined), stored: false }
    }
    const k = dayOf(keep)
    const o = dayOf(other)
    if (o.due < k.due && !o.stored)
      db.prepare(
        `INSERT INTO idea_reviews (proposition_id, interval_days, due) VALUES (?, ?, ?)
         ON CONFLICT(proposition_id) DO UPDATE SET interval_days = excluded.interval_days,
           due = excluded.due, last_reviewed = NULL, last_verdict = NULL`
      ).run(keep, FIRST_DAYS, o.due)
    else if (o.due < k.due)
      db.prepare(
        `INSERT INTO idea_reviews (proposition_id, interval_days, due, last_reviewed, last_verdict)
         SELECT ?, interval_days, due, last_reviewed, last_verdict FROM idea_reviews WHERE proposition_id = ?
         ON CONFLICT(proposition_id) DO UPDATE SET interval_days = excluded.interval_days,
           due = excluded.due, last_reviewed = excluded.last_reviewed, last_verdict = excluded.last_verdict`
      ).run(keep, other)
    // Suggested next ideas that built on it now build on the concept.
    for (const n of db.prepare('SELECT id, after FROM next_ideas').all() as Row[]) {
      let after: unknown
      try {
        after = JSON.parse(n.after as string)
      } catch {
        continue
      }
      if (!Array.isArray(after) || !after.includes(other)) continue
      const moved = [...new Set(after.map((x) => (x === other ? keep : x)))]
      db.prepare('UPDATE next_ideas SET after = ? WHERE id = ?').run(
        JSON.stringify(moved),
        n.id as number
      )
    }
    db.prepare('DELETE FROM propositions WHERE id = ?').run(other)
  }

  /** Drops repeated premises, links from an idea to itself, and links that repeat another. */
  private cleanChains(): void {
    const db = this.db
    db.exec(`DELETE FROM chain_premises WHERE rowid NOT IN (
      SELECT MIN(rowid) FROM chain_premises GROUP BY chain_id, proposition_id)`)
    // A premise that became the conclusion goes; the chain's other premises still lead to it.
    db.exec(`DELETE FROM chain_premises WHERE proposition_id =
      (SELECT conclusion_id FROM chains c WHERE c.id = chain_premises.chain_id)`)
    db.exec('DELETE FROM chains WHERE id NOT IN (SELECT chain_id FROM chain_premises)')
    const seen = new Set<string>()
    const rows = db
      .prepare(
        `SELECT c.id, c.conclusion_id, GROUP_CONCAT(cp.proposition_id) AS ps FROM chains c
         JOIN chain_premises cp ON cp.chain_id = c.id GROUP BY c.id ORDER BY c.id`
      )
      .all() as Row[]
    for (const r of rows) {
      const key = `${r.conclusion_id as number}<${String(r.ps)
        .split(',')
        .map(Number)
        .sort((a, b) => a - b)
        .join(',')}`
      if (seen.has(key)) db.prepare('DELETE FROM chains WHERE id = ?').run(r.id as number)
      else seen.add(key)
    }
  }

  /** Every idea, grouped by where it first came from (for the tidy-up). */
  allIdeas(): Proposition[] {
    return (
      this.db
        .prepare(
          `SELECT p.* FROM propositions p ORDER BY
             (SELECT MIN(added_at) FROM provenance pv WHERE pv.proposition_id = p.id), p.id`
        )
        .all() as Row[]
    ).map(toProposition)
  }

  /** Every link as premise → conclusion pairs. */
  allLinks(): Array<{ source: number; target: number }> {
    return (
      this.db
        .prepare(
          `SELECT cp.proposition_id AS source, c.conclusion_id AS target FROM chain_premises cp
           JOIN chains c ON c.id = cp.chain_id ORDER BY c.id, cp.position`
        )
        .all() as Row[]
    ).map((r) => ({ source: r.source as number, target: r.target as number }))
  }

  /** He isn't interested: the suggestion is hidden for good. */
  dismissNext(id: number): void {
    this.db.prepare('UPDATE next_ideas SET dismissed = 1 WHERE id = ?').run(id)
  }

  updateProposition(id: number, text: string): Proposition {
    const clean = text.replace(/\s+/g, ' ').trim()
    this.db
      .prepare('UPDATE propositions SET text = ?, norm = ?, updated_at = ? WHERE id = ?')
      .run(clean, normaliseClaim(clean), now(), id)
    return this.get(id)!
  }

  /** The ideas that came from one lesson or file, in the order they were added. */
  fromSource(kind: SourceKind, sourceId: string): Proposition[] {
    return (
      this.db
        .prepare(
          `SELECT p.* FROM provenance pv JOIN propositions p ON p.id = pv.proposition_id
           WHERE pv.kind = ? AND pv.source_id = ? ORDER BY pv.added_at, p.id`
        )
        .all(kind, sourceId) as Row[]
    ).map(toProposition)
  }

  /** The id of an idea that says the same thing, if one is stored. */
  findSame(text: string): number | null {
    const r = this.db
      .prepare('SELECT id FROM propositions WHERE norm = ?')
      .get(normaliseClaim(text)) as Row | undefined
    return r ? (r.id as number) : null
  }

  get(id: number): Proposition | null {
    const r = this.db.prepare('SELECT * FROM propositions WHERE id = ?').get(id) as Row | undefined
    return r ? toProposition(r) : null
  }

  /** Deletes an idea and every chain it is part of, and remembers it so it isn't extracted again. */
  deleteProposition(id: number): void {
    const p = this.db.prepare('SELECT norm FROM propositions WHERE id = ?').get(id) as
      Row | undefined
    if (!p) return
    this.db.exec('BEGIN')
    try {
      this.db
        .prepare(
          'DELETE FROM chains WHERE conclusion_id = ? OR id IN (SELECT chain_id FROM chain_premises WHERE proposition_id = ?)'
        )
        .run(id, id)
      this.db.prepare('DELETE FROM propositions WHERE id = ?').run(id)
      this.db
        .prepare('INSERT OR IGNORE INTO graph_tombstones (norm) VALUES (?)')
        .run(p.norm as string)
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  isTombstoned(text: string): boolean {
    return !!this.db
      .prepare('SELECT 1 FROM graph_tombstones WHERE norm = ?')
      .get(normaliseClaim(text))
  }

  /** Ideas tagged exactly with the query, then ideas sharing words with it, best matches first. */
  search(text: string, limit: number): Proposition[] {
    const tagged = (
      this.db
        .prepare('SELECT * FROM propositions WHERE tag = ? ORDER BY created_at DESC LIMIT ?')
        .all(text.trim().toLowerCase(), limit) as Row[]
    ).map(toProposition)
    const q = anyWordQuery(text)
    let words: Proposition[] = []
    if (q)
      try {
        words = (
          this.db
            .prepare(
              `SELECT p.* FROM propositions_fts f JOIN propositions p ON p.id = f.rowid
               WHERE propositions_fts MATCH ? ORDER BY bm25(propositions_fts) LIMIT ?`
            )
            .all(q, limit) as Row[]
        ).map(toProposition)
      } catch {
        words = []
      }
    const seen = new Set(tagged.map((p) => p.id))
    return [...tagged, ...words.filter((p) => !seen.has(p.id))].slice(0, limit)
  }

  /** Every area with its colour and idea count, biggest first. */
  areas(): Area[] {
    return (
      this.db
        .prepare(
          `SELECT a.id, a.name, a.colour, COUNT(p.id) AS n FROM areas a
           LEFT JOIN propositions p ON p.area_id = a.id
           GROUP BY a.id ORDER BY n DESC, a.name`
        )
        .all() as Row[]
    ).map((r) => ({
      id: r.id as number,
      name: r.name as string,
      colour: AREA_PALETTE[(r.colour as number) % AREA_PALETTE.length],
      count: r.n as number
    }))
  }

  /** The area with this name (matched ignoring case, spacing and "&"), made if new; null when blank. */
  ensureArea(name: string | null | undefined): number | null {
    const clean = (name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)
    const key = areaKey(clean)
    if (!key) return null
    const found = this.db.prepare('SELECT id FROM areas WHERE name_key = ?').get(key) as
      Row | undefined
    if (found) return found.id as number
    const used = (this.db.prepare('SELECT colour FROM areas').all() as Row[]).map(
      (r) => r.colour as number
    )
    const r = this.db
      .prepare('INSERT INTO areas (name, name_key, colour, created_at) VALUES (?, ?, ?, ?)')
      .run(clean, key, nextColour(used), now())
    return Number(r.lastInsertRowid)
  }

  /** Renames an area; renaming it to another area's name merges that area into this one. */
  renameArea(id: number, name: string): void {
    const clean = name.replace(/\s+/g, ' ').trim().slice(0, 40)
    const key = areaKey(clean)
    if (!key) throw new Error(tMain('main.data.graph.area_needs_name'))
    this.db.exec('BEGIN')
    try {
      const other = this.db
        .prepare('SELECT id FROM areas WHERE name_key = ? AND id != ?')
        .get(key, id) as Row | undefined
      if (other) {
        const o = other.id as number
        this.db.prepare('UPDATE propositions SET area_id = ? WHERE area_id = ?').run(id, o)
        this.db.prepare('UPDATE next_ideas SET area_id = ? WHERE area_id = ?').run(id, o)
        this.db.prepare('DELETE FROM areas WHERE id = ?').run(o)
      }
      this.db.prepare('UPDATE areas SET name = ?, name_key = ? WHERE id = ?').run(clean, key, id)
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }

  /** Sets an idea's example, area or tag (only the fields given). */
  setIdeaFields(
    id: number,
    f: { example?: string | null; areaId?: number | null; tag?: string | null }
  ): void {
    const cols: Array<[string, unknown]> = []
    if (f.example !== undefined) cols.push(['example', f.example])
    if (f.areaId !== undefined) cols.push(['area_id', f.areaId])
    if (f.tag !== undefined) cols.push(['tag', f.tag])
    if (!cols.length) return
    this.db
      .prepare(`UPDATE propositions SET ${cols.map(([c]) => `${c} = ?`).join(', ')} WHERE id = ?`)
      .run(...(cols.map(([, v]) => v) as Array<string | number | null>), id)
  }

  /** The tags used most, for the extractor to reuse. */
  topTags(limit: number): string[] {
    return (
      this.db
        .prepare(
          `SELECT tag, COUNT(*) AS n FROM propositions WHERE tag IS NOT NULL
           GROUP BY tag ORDER BY n DESC, tag LIMIT ?`
        )
        .all(limit) as Row[]
    ).map((r) => r.tag as string)
  }

  recent(limit: number): Proposition[] {
    return (
      this.db
        .prepare('SELECT * FROM propositions ORDER BY created_at DESC, id DESC LIMIT ?')
        .all(limit) as Row[]
    ).map(toProposition)
  }

  /** The chains touching these ideas, and the ideas at their other ends. */
  neighbours(ids: number[]): { propositions: Proposition[]; chains: Chain[] } {
    const chains = new Map<number, Chain>()
    for (const id of ids) for (const c of this.chainsFor(id)) chains.set(c.id, c)
    const all = new Set(ids)
    for (const c of chains.values()) [...c.premiseIds, c.conclusionId].forEach((i) => all.add(i))
    const propositions = [...all].map((i) => this.get(i)).filter((p): p is Proposition => !!p)
    return { propositions, chains: [...chains.values()] }
  }

  /** Every chain this idea is a premise or the conclusion of. */
  chainsFor(id: number): Chain[] {
    const rows = this.db
      .prepare(
        `SELECT DISTINCT c.id, c.conclusion_id, c.note FROM chains c
         LEFT JOIN chain_premises cp ON cp.chain_id = c.id
         WHERE c.conclusion_id = ? OR cp.proposition_id = ? ORDER BY c.id`
      )
      .all(id, id) as Row[]
    const premises = this.db.prepare(
      'SELECT proposition_id FROM chain_premises WHERE chain_id = ? ORDER BY position'
    )
    return rows.map((r) => ({
      id: r.id as number,
      conclusionId: r.conclusion_id as number,
      note: (r.note as string | null) ?? null,
      premiseIds: (premises.all(r.id as number) as Row[]).map((p) => p.proposition_id as number)
    }))
  }

  /** Where an idea came from, oldest first, labelled with the lesson title or file name. */
  provenance(id: number): Provenance[] {
    const rows = this.db
      .prepare(
        `SELECT pv.kind, pv.source_id, s.title, s.short_title, f.path FROM provenance pv
         LEFT JOIN sessions s ON pv.kind = 'session' AND s.id = pv.source_id
         LEFT JOIN library_files f ON pv.kind = 'file' AND f.id = CAST(pv.source_id AS INTEGER)
         WHERE pv.proposition_id = ? ORDER BY pv.added_at, pv.rowid`
      )
      .all(id) as Row[]
    return rows.map((r) => ({
      kind: r.kind as SourceKind,
      sourceId: r.source_id as string,
      label: sourceLabel(r)
    }))
  }

  /** Ideas learned from `fromIso` (inclusive) up to `toIso` (exclusive), oldest first. */
  createdBetween(fromIso: string, toIso: string): Array<{ id: number; createdAt: string }> {
    return (
      this.db
        .prepare(
          'SELECT id, created_at FROM propositions WHERE created_at >= ? AND created_at < ? ORDER BY created_at, id'
        )
        .all(fromIso, toIso) as Row[]
    ).map((r) => ({ id: r.id as number, createdAt: r.created_at as string }))
  }

  /**
   * Like `createdBetween`, but only the ideas a lesson taught him: those with a session among their
   * sources. Ideas the graph took from a library file alone (GraphExtractor.addFile) are left out,
   * since adding a textbook teaches him nothing yet.
   */
  learnedBetween(fromIso: string, toIso: string): Array<{ id: number; createdAt: string }> {
    return (
      this.db
        .prepare(
          `SELECT p.id, p.created_at FROM propositions p
           WHERE p.created_at >= ? AND p.created_at < ?
             AND EXISTS (SELECT 1 FROM provenance pv WHERE pv.proposition_id = p.id AND pv.kind = 'session')
           ORDER BY p.created_at, p.id`
        )
        .all(fromIso, toIso) as Row[]
    ).map((r) => ({ id: r.id as number, createdAt: r.created_at as string }))
  }

  /** The graph for the graph view: the newest `limit` ideas, their sources and the arrows from
   * each premise to its conclusion (only between drawn ideas). Three queries in all. */
  map(limit = 400): GraphMapData {
    const total = (this.db.prepare('SELECT COUNT(*) AS n FROM propositions').get() as Row)
      .n as number
    const rows = this.db
      .prepare(
        'SELECT id, name, text, area_id, tag, created_at FROM propositions ORDER BY created_at DESC, id DESC LIMIT ?'
      )
      .all(limit) as Row[]
    const drawn = new Set(rows.map((r) => r.id as number))
    const sources = new Map<number, string[]>()
    const labels = new Map<string, string>()
    const prov = this.db
      .prepare(
        `SELECT pv.proposition_id, pv.kind, pv.source_id, s.title, s.short_title, f.path FROM provenance pv
         LEFT JOIN sessions s ON pv.kind = 'session' AND s.id = pv.source_id
         LEFT JOIN library_files f ON pv.kind = 'file' AND f.id = CAST(pv.source_id AS INTEGER)
         ORDER BY pv.added_at, pv.rowid`
      )
      .all() as Row[]
    for (const r of prov) {
      const id = r.proposition_id as number
      if (!drawn.has(id)) continue
      const key = `${r.kind as string}:${r.source_id as string}`
      const list = sources.get(id) ?? []
      if (!list.includes(key)) list.push(key)
      sources.set(id, list)
      if (!labels.has(key)) labels.set(key, sourceLabel(r))
    }
    const ideas: MapIdea[] = rows.map((r) => {
      const keys = sources.get(r.id as number) ?? []
      return {
        id: r.id as number,
        name: (r.name as string | null) ?? null,
        text: r.text as string,
        group: keys[0] ?? 'none',
        sources: keys,
        areaId: r.area_id === null || r.area_id === undefined ? '' : String(r.area_id),
        tag: (r.tag as string | null) ?? null,
        active: localDate(new Date(r.created_at as string))
      }
    })
    const counts = new Map<string, number>()
    for (const i of ideas) counts.set(i.group, (counts.get(i.group) ?? 0) + 1)
    const groups = [...counts.entries()]
      .map(([key, count]) => ({
        key,
        label: labels.get(key) ?? tMain('main.data.graph.no_source'),
        count
      }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    const seen = new Set<string>()
    const links: GraphMapData['links'] = []
    const edges = this.db
      .prepare(
        `SELECT cp.proposition_id AS source, c.conclusion_id AS target FROM chain_premises cp
         JOIN chains c ON c.id = cp.chain_id ORDER BY c.id, cp.position`
      )
      .all() as Row[]
    for (const e of edges) {
      const source = e.source as number
      const target = e.target as number
      const key = `${source}>${target}`
      if (source === target || !drawn.has(source) || !drawn.has(target) || seen.has(key)) continue
      seen.add(key)
      links.push({ source, target })
    }
    const chains: NonNullable<GraphMapData['chains']> = []
    const steps = this.db
      .prepare(
        `SELECT c.id AS chain, c.conclusion_id AS conclusion, cp.proposition_id AS premise
         FROM chains c JOIN chain_premises cp ON cp.chain_id = c.id ORDER BY c.id, cp.position`
      )
      .all() as Row[]
    const byChain = new Map<number, { conclusion: number; premises: number[] }>()
    for (const r of steps) {
      const conclusion = r.conclusion as number
      const premise = r.premise as number
      if (!drawn.has(conclusion) || !drawn.has(premise) || premise === conclusion) continue
      const c = byChain.get(r.chain as number) ?? { conclusion, premises: [] }
      if (!c.premises.includes(premise)) c.premises.push(premise)
      byChain.set(r.chain as number, c)
    }
    for (const [id, c] of byChain) if (c.premises.length >= 2) chains.push({ id, ...c })
    return { ideas, links, groups, total, chains, next: this.nextIdeas() }
  }

  /**
   * Every lesson or file that left ideas, with its reasoning chains and the ideas in no chain, for
   * the Chains tab. A chain belongs to the source of its conclusion; premises that no longer exist
   * are dropped, and a chain left with none (or whose conclusion is gone) is not listed. Newest
   * first.
   */
  chainsBySource(): ChainSource[] {
    const ideaRows = this.db
      .prepare('SELECT id, name, text, created_at FROM propositions')
      .all() as Row[]
    const ideas = new Map<number, { id: number; name: string | null; text: string; at: string }>()
    for (const r of ideaRows)
      ideas.set(r.id as number, {
        id: r.id as number,
        name: (r.name as string | null) ?? null,
        text: r.text as string,
        at: r.created_at as string
      })
    const first = new Map<number, string>()
    const labels = new Map<string, string>()
    const prov = this.db
      .prepare(
        `SELECT pv.proposition_id, pv.kind, pv.source_id, s.title, s.short_title, f.path FROM provenance pv
         LEFT JOIN sessions s ON pv.kind = 'session' AND s.id = pv.source_id
         LEFT JOIN library_files f ON pv.kind = 'file' AND f.id = CAST(pv.source_id AS INTEGER)
         ORDER BY pv.added_at, pv.rowid`
      )
      .all() as Row[]
    for (const r of prov) {
      const id = r.proposition_id as number
      if (!ideas.has(id)) continue
      const key = `${r.kind as string}:${r.source_id as string}`
      if (!first.has(id)) first.set(id, key)
      if (!labels.has(key)) labels.set(key, sourceLabel(r))
    }
    const view = (id: number): { id: number; name: string | null; text: string } => {
      const i = ideas.get(id)!
      return { id: i.id, name: i.name, text: i.text }
    }
    const notes = new Map<number, string | null>()
    const steps = new Map<number, { conclusion: number; premises: number[] }>()
    const chainRows = this.db
      .prepare('SELECT id, conclusion_id, note FROM chains ORDER BY id')
      .all() as Row[]
    for (const r of chainRows) {
      steps.set(r.id as number, { conclusion: r.conclusion_id as number, premises: [] })
      notes.set(r.id as number, (r.note as string | null) || null)
    }
    const premiseRows = this.db
      .prepare('SELECT chain_id, proposition_id FROM chain_premises ORDER BY chain_id, position')
      .all() as Row[]
    for (const r of premiseRows) {
      const step = steps.get(r.chain_id as number)
      const p = r.proposition_id as number
      if (step && ideas.has(p) && p !== step.conclusion && !step.premises.includes(p))
        step.premises.push(p)
    }
    const bySource = new Map<string, ChainSource>()
    const sourceOf = (id: number): ChainSource => {
      // Ideas with no source (their lesson was deleted) share one trailing row.
      const key = first.get(id) ?? 'none'
      let src = bySource.get(key)
      if (!src) {
        src = {
          key,
          label:
            key === 'none' ? tMain('main.data.graph.chains_no_source') : (labels.get(key) ?? ''),
          newest: '',
          ideas: 0,
          chains: [],
          alone: []
        }
        bySource.set(key, src)
      }
      return src
    }
    // "In a chain" is per lesson: an idea is listed alone under its own lesson unless one of that
    // lesson's chains shows it, even when another lesson's chain uses it as a premise.
    const inChain = new Map<string, Set<number>>()
    for (const [id, step] of steps) {
      if (!ideas.has(step.conclusion) || step.premises.length === 0) continue
      const src = sourceOf(step.conclusion)
      src.chains.push({
        id,
        premises: step.premises.map(view),
        conclusion: view(step.conclusion),
        note: notes.get(id) ?? null
      })
      const shown = inChain.get(src.key) ?? new Set<number>()
      for (const p of [...step.premises, step.conclusion]) shown.add(p)
      inChain.set(src.key, shown)
    }
    for (const i of [...ideas.values()].sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id)) {
      const src = sourceOf(i.id)
      src.ideas += 1
      if (i.at > src.newest) src.newest = i.at
      if (!inChain.get(src.key)?.has(i.id)) src.alone.push(view(i.id))
    }
    return [...bySource.values()].sort(
      (a, b) =>
        Number(a.key === 'none') - Number(b.key === 'none') ||
        b.newest.localeCompare(a.newest) ||
        a.label.localeCompare(b.label)
    )
  }

  /** One page of ideas, newest first, optionally matching a search. */
  list(offset: number, limit: number, query?: string): { items: Proposition[]; total: number } {
    if (query?.trim()) {
      const all = this.search(query, 1000)
      return { items: all.slice(offset, offset + limit), total: all.length }
    }
    const total = (this.db.prepare('SELECT COUNT(*) AS n FROM propositions').get() as Row)
      .n as number
    const items = (
      this.db
        .prepare('SELECT * FROM propositions ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?')
        .all(limit, offset) as Row[]
    ).map(toProposition)
    return { items, total }
  }

  startRun(kind: SourceKind, sourceId: string): void {
    this.db
      .prepare(
        `INSERT INTO graph_runs (kind, source_id, status, added, reused, error, ran_at)
         VALUES (?, ?, 'running', 0, 0, NULL, ?)
         ON CONFLICT(kind, source_id) DO UPDATE SET status = 'running', error = NULL, ran_at = excluded.ran_at`
      )
      .run(kind, sourceId, now())
  }

  finishRun(
    kind: SourceKind,
    sourceId: string,
    counts: { added: number; reused: number },
    upto: number | null = null
  ): void {
    this.db
      .prepare(
        `INSERT INTO graph_runs (kind, source_id, status, added, reused, error, ran_at, upto)
         VALUES (?, ?, 'done', ?, ?, NULL, ?, ?)
         ON CONFLICT(kind, source_id) DO UPDATE SET status = 'done', added = excluded.added,
           reused = excluded.reused, error = NULL, ran_at = excluded.ran_at, upto = excluded.upto`
      )
      .run(kind, sourceId, counts.added, counts.reused, now(), upto)
  }

  /**
   * When the graph came into use. Lessons from before it are never extracted automatically, so
   * the first launch doesn't spend his usage on old lessons. Set once (or to `at`, in tests).
   */
  markGraphStart(at?: string): void {
    this.db
      .prepare(
        `INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = CASE WHEN ? THEN excluded.value ELSE value END`
      )
      .run(SINCE_KEY, at ?? now(), at ? 1 : 0)
  }

  graphStart(): string | null {
    const r = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(SINCE_KEY) as
      Row | undefined
    return r ? (r.value as string) : null
  }

  failRun(kind: SourceKind, sourceId: string, error: string): void {
    this.db
      .prepare(
        `INSERT INTO graph_runs (kind, source_id, status, added, reused, error, ran_at)
         VALUES (?, ?, 'failed', 0, 0, ?, ?)
         ON CONFLICT(kind, source_id) DO UPDATE SET status = 'failed', error = excluded.error, ran_at = excluded.ran_at`
      )
      .run(kind, sourceId, error, now())
  }

  /** Runs still 'running' when the app last closed never finished; they can be retried. */
  failInterruptedRuns(): void {
    this.db
      .prepare("UPDATE graph_runs SET status = 'failed', error = ? WHERE status = 'running'")
      .run(tMain('main.data.graph.run_cut_off'))
  }

  deleteRun(kind: SourceKind, sourceId: string): void {
    this.db.prepare('DELETE FROM graph_runs WHERE kind = ? AND source_id = ?').run(kind, sourceId)
  }

  getRun(kind: SourceKind, sourceId: string): GraphRun | null {
    const r = this.db
      .prepare('SELECT * FROM graph_runs WHERE kind = ? AND source_id = ?')
      .get(kind, sourceId) as Row | undefined
    return r ? toRun(r) : null
  }

  runs(limit: number): GraphRun[] {
    return (
      this.db.prepare('SELECT * FROM graph_runs ORDER BY ran_at DESC LIMIT ?').all(limit) as Row[]
    ).map(toRun)
  }

  /** Whether ideas are extracted from lessons automatically (on unless he switched it off). */
  autoExtract(): boolean {
    const r = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(AUTO_KEY) as
      Row | undefined
    return r ? r.value !== 'off' : true
  }

  /** Whether the one tidy-up with section-sized concepts has been applied; Tidy up then goes. */
  tidyDone(): boolean {
    return !!this.db.prepare('SELECT 1 FROM settings WHERE key = ?').get(TIDY_DONE_KEY)
  }

  markTidyDone(): void {
    this.db
      .prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
      .run(TIDY_DONE_KEY, now())
  }

  setAutoExtract(on: boolean): void {
    this.db
      .prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      )
      .run(AUTO_KEY, on ? 'on' : 'off')
  }
}

function toRun(r: Row): GraphRun {
  return {
    kind: r.kind as SourceKind,
    sourceId: r.source_id as string,
    status: r.status as GraphRun['status'],
    added: r.added as number,
    reused: r.reused as number,
    error: (r.error as string | null) ?? null,
    ranAt: r.ran_at as string,
    upto: (r.upto as number | null | undefined) ?? null
  }
}
