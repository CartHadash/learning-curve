import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { GraphRepo } from '../../src/main/db/graph-repo'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { ReviewsRepo } from '../../src/main/db/reviews-repo'
import type { Source } from '../../src/core/graph/types'
import type { ExtractionResult } from '../../src/core/graph/extraction'
import type { TidyConcept } from '../../src/core/graph/tidy'
import { displayTitle } from '../../src/core/lesson/lesson-name'

let graph: GraphRepo
let db: ReturnType<typeof openDatabase>
let sessions: SessionsRepo

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  graph = new GraphRepo(db)
  sessions = new SessionsRepo(db)
})

const from = (sourceId: string): Source => ({ kind: 'session', sourceId })

describe('GraphRepo', () => {
  it('adds a proposition once and records both lessons as its sources', () => {
    const a = sessions.createSession('Planes', 'sonnet')
    const b = sessions.createSession('Distance to a plane', 'sonnet')
    const first = graph.addProposition('The normal of ax+by+cz=d is (a,b,c)', from(a.id))
    const second = graph.addProposition(
      ' the normal of ax + by + cz = d is (a, b, c). ',
      from(b.id)
    )
    expect(first.created).toBe(true)
    expect(second).toEqual({ id: first.id, created: false })
    expect(graph.list(0, 10).total).toBe(1)
    expect(graph.provenance(first.id).map((p) => p.label)).toEqual([
      'Planes',
      'Distance to a plane'
    ])
  })

  it('drops a chain whose ids are missing or circular', () => {
    const p1 = graph.addProposition('A plane is fixed by a point and a normal', from('s')).id
    const p2 = graph.addProposition('Every line in the plane is perpendicular to n', from('s')).id
    expect(graph.addChain([p1, 999], p2, null, from('s'))).toBeNull()
    expect(graph.addChain([p1, p2], p2, null, from('s'))).toBeNull()
    expect(graph.chainsFor(p1)).toEqual([])
    const ok = graph.addChain([p1], p2, 'by definition', from('s'))
    expect(ok).toMatchObject({ premiseIds: [p1], conclusionId: p2, note: 'by definition' })
  })

  it('deleting an idea removes its chains and keeps it from coming back', () => {
    const p1 = graph.addProposition('The normal of ax+by+cz=d is (a,b,c)', from('s')).id
    const p2 = graph.addProposition('Distance uses the normal', from('s')).id
    graph.addChain([p1], p2, null, from('s'))
    graph.deleteProposition(p1)
    expect(graph.chainsFor(p2)).toEqual([])
    expect(graph.isTombstoned('the normal of ax+by+cz=d is (a,b,c)')).toBe(true)
    expect(graph.isTombstoned('Distance uses the normal')).toBe(false)
  })

  it('searches ideas by words', () => {
    graph.addProposition('A vector has a size and a direction', from('s'))
    graph.addProposition('Projection of v onto n is (v·n)/|n|', from('s'))
    expect(graph.search('projection', 5)[0].text).toBe('Projection of v onto n is (v·n)/|n|')
    expect(graph.search('distance via projection of vectors', 5).length).toBe(2)
    expect(graph.search('"', 5)).toEqual([])
  })

  it('pages the list and counts the total', () => {
    for (let i = 0; i < 25; i++) graph.addProposition(`Idea number ${i} about planes`, from('s'))
    const page = graph.list(20, 10)
    expect(page.items).toHaveLength(5)
    expect(page.total).toBe(25)
  })

  it('map returns ideas with their first source as group, and premise→conclusion links', () => {
    const l1 = sessions.createSession('Planes', 'sonnet')
    const l2 = sessions.createSession('Lines', 'sonnet')
    const a = graph.addProposition('A plane is fixed by a point and a normal', from(l1.id)).id
    const b = graph.addProposition('A line is fixed by a point and a direction', from(l2.id)).id
    const c = graph.addProposition(
      'A line meets a plane where its point satisfies it',
      from(l1.id)
    ).id
    graph.addProposition('A line meets a plane where its point satisfies it', from(l2.id))
    graph.addChain([a, b], c, null, from(l1.id))
    const m = graph.map()
    expect(m.ideas).toHaveLength(3)
    expect(m.total).toBe(3)
    expect(m.links).toEqual([
      { source: a, target: c },
      { source: b, target: c }
    ])
    const cIdea = m.ideas.find((i) => i.id === c)!
    expect(cIdea.group).toBe(`session:${l1.id}`)
    expect(cIdea.sources).toEqual([`session:${l1.id}`, `session:${l2.id}`])
    expect(m.groups[0]).toEqual({ key: `session:${l1.id}`, label: 'Planes', count: 2 })
  })

  it('map lists chains with two or more drawn premises, leaving out thinner ones', () => {
    const a = graph.addProposition('Alpha idea about planes', from('s')).id
    const b = graph.addProposition('Beta idea about lines', from('s')).id
    const c = graph.addProposition('Gamma idea about meeting points', from('s')).id
    const d = graph.addProposition('Delta idea about momentum', from('s')).id
    const e = graph.addProposition('Epsilon idea about energy', from('s')).id
    graph.addChain([a, b], c, null, from('s'))
    graph.addChain([a], d, null, from('s'))
    const m = graph.map()
    expect(m.chains).toEqual([{ id: expect.any(Number), premises: [a, b], conclusion: c }])
    expect(m.links).toContainEqual({ source: a, target: d })
    // A chain whose idea is gone (deleted) is not drawn.
    graph.addChain([d, e], c, null, from('s'))
    graph.deleteProposition(e)
    expect(graph.map().chains!.map((x) => x.conclusion)).toEqual([c])
  })

  it('chainsBySource groups chains under the lesson of their conclusion, with the lone ideas', () => {
    const l1 = sessions.createSession('Planes', 'sonnet')
    const l2 = sessions.createSession('Empty lesson', 'sonnet')
    const a = graph.addProposition('Alpha idea about planes', from(l1.id)).id
    const b = graph.addProposition('Beta idea about lines', from(l1.id)).id
    const c = graph.addProposition('Gamma idea about meeting points', from(l1.id)).id
    const d = graph.addProposition('Delta idea about momentum', from(l1.id)).id
    graph.addChain([a, b], c, 'together', from(l1.id))
    const out = graph.chainsBySource()
    expect(out.map((s) => s.label)).toEqual(['Planes'])
    expect(l2.id).toBeTruthy()
    expect(out[0]).toMatchObject({ key: `session:${l1.id}`, ideas: 4 })
    expect(out[0].chains).toEqual([
      {
        id: expect.any(Number),
        premises: [
          { id: a, name: null, text: 'Alpha idea about planes' },
          { id: b, name: null, text: 'Beta idea about lines' }
        ],
        conclusion: { id: c, name: null, text: 'Gamma idea about meeting points' },
        note: 'together'
      }
    ])
    expect(out[0].alone.map((i) => i.id)).toEqual([d])
    expect(out[0].newest).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })

  it('chainsBySource drops a missing premise and unlists a chain left with none', () => {
    const l1 = sessions.createSession('Planes', 'sonnet')
    const a = graph.addProposition('Alpha idea about planes', from(l1.id)).id
    const b = graph.addProposition('Beta idea about lines', from(l1.id)).id
    const c = graph.addProposition('Gamma idea about meeting points', from(l1.id)).id
    graph.addChain([a, b], c, null, from(l1.id))
    // A tidy-up can leave a chain pointing at an idea that is gone.
    db.prepare('DELETE FROM propositions WHERE id = ?').run(b)
    let out = graph.chainsBySource()
    expect(out[0].chains[0].premises.map((p) => p.id)).toEqual([a])
    db.prepare('DELETE FROM propositions WHERE id = ?').run(a)
    out = graph.chainsBySource()
    expect(out[0].chains).toEqual([])
    expect(out[0].alone.map((i) => i.id)).toEqual([c])
  })

  it('chainsBySource lists an idea under its own lesson when only another lesson chains it', () => {
    const l1 = sessions.createSession('Old lesson', 'sonnet')
    const a = graph.addProposition('Alpha idea about planes', from(l1.id)).id
    graph.addProposition('Beta idea about lines', from(l1.id))
    const l2 = sessions.createSession('New lesson', 'sonnet')
    const c = graph.addProposition('Gamma idea about meeting points', from(l2.id)).id
    // The newer lesson builds on an older fact: a is a premise in l2's chain only.
    graph.addChain([a], c, null, from(l2.id))
    const out = graph.chainsBySource()
    const old = out.find((s) => s.key === `session:${l1.id}`)!
    const fresh = out.find((s) => s.key === `session:${l2.id}`)!
    expect(old.chains).toEqual([])
    expect(old.ideas).toBe(2)
    // Every idea the old lesson counts is one of its rows.
    expect(old.alone.map((i) => i.id)).toContain(a)
    expect(old.alone).toHaveLength(old.ideas)
    expect(fresh.chains.map((ch) => ch.premises.map((p) => p.id))).toEqual([[a]])
    expect(fresh.alone).toEqual([])
  })

  it('chainsBySource keeps the ideas of a deleted lesson in a trailing row', () => {
    const l1 = sessions.createSession('Planes', 'sonnet')
    const l2 = sessions.createSession('Gone soon', 'sonnet')
    graph.addProposition('Alpha idea about planes', from(l1.id))
    const x = graph.addProposition('Xi idea about vectors', from(l2.id)).id
    const y = graph.addProposition('Upsilon idea about lengths', from(l2.id)).id
    const z = graph.addProposition('Zeta idea about angles', from(l2.id)).id
    graph.addChain([x], y, null, from(l2.id))
    sessions.deleteSession(l2.id)
    const out = graph.chainsBySource()
    expect(out.map((s) => s.key)).toEqual([`session:${l1.id}`, 'none'])
    const gone = out[1]
    expect(gone.label).toBeTruthy()
    expect(gone.ideas).toBe(3)
    expect(gone.chains.map((c) => c.conclusion.id)).toEqual([y])
    expect(gone.alone.map((i) => i.id)).toEqual([z])
  })

  it('map leaves out a chain when the cap hides all but one premise', () => {
    const ids = [1, 2, 3, 4, 5].map((n) => graph.addProposition(`Idea number ${n}`, from('s')).id)
    graph.addChain([ids[0], ids[1]], ids[4], null, from('s'))
    graph.addChain([ids[2], ids[0]], ids[4], null, from('s'))
    const m = graph.map(3)
    expect(m.chains).toEqual([])
  })

  it('map caps at the newest ideas and drops links to ideas not drawn', () => {
    const ids = [1, 2, 3, 4, 5].map((n) => graph.addProposition(`Idea number ${n}`, from('s')).id)
    graph.addChain([ids[0]], ids[4], null, from('s'))
    const m = graph.map(3)
    expect(m.ideas.map((i) => i.id).sort()).toEqual(ids.slice(2).sort())
    expect(m.total).toBe(5)
    expect(m.links).toEqual([])
  })

  it('remembers each run by source', () => {
    graph.startRun('session', 'A')
    expect(graph.getRun('session', 'A')?.status).toBe('running')
    graph.finishRun('session', 'A', { added: 3, reused: 1 })
    expect(graph.getRun('session', 'A')).toMatchObject({ status: 'done', added: 3, reused: 1 })
    graph.failRun('session', 'B', 'Claude is busy')
    expect(graph.getRun('session', 'B')).toMatchObject({
      status: 'failed',
      error: 'Claude is busy'
    })
  })

  it('edits an idea and keeps the automatic setting', () => {
    const p = graph.addProposition('A normal is parallel to the plane', from('s')).id
    expect(graph.updateProposition(p, 'A normal is perpendicular to the plane').text).toBe(
      'A normal is perpendicular to the plane'
    )
    expect(graph.autoExtract()).toBe(true)
    graph.setAutoExtract(false)
    expect(graph.autoExtract()).toBe(false)
  })

  it('remembers that the one tidy-up with section-sized concepts was applied', () => {
    expect(graph.tidyDone()).toBe(false)
    graph.markTidyDone()
    expect(graph.tidyDone()).toBe(true)
  })

  it('marks runs cut off when the app closed as failed', () => {
    graph.startRun('session', 'A')
    graph.failInterruptedRuns()
    expect(graph.getRun('session', 'A')).toMatchObject({ status: 'failed' })
    expect(graph.getRun('session', 'A')?.error).toMatch(/closed/i)
  })

  it('lists the ideas from one lesson and finds an existing copy of an idea', () => {
    const a = graph.addProposition('A plane has a normal vector', from('A')).id
    graph.addProposition('Vectors add tip to tail', from('B'))
    graph.addSource(a, from('B'))
    expect(graph.fromSource('session', 'A').map((p) => p.id)).toEqual([a])
    expect(graph.fromSource('session', 'B')).toHaveLength(2)
    expect(graph.findSame(' a plane has a normal vector. ')).toBe(a)
    expect(graph.findSame('Something new entirely')).toBeNull()
  })

  it('adding the same chain twice keeps one', () => {
    const p1 = graph.addProposition('A plane is fixed by a point and a normal', from('s')).id
    const p2 = graph.addProposition('Every line in the plane is perpendicular to n', from('s')).id
    const p3 = graph.addProposition('The normal is perpendicular to the plane', from('s')).id
    graph.addChain([p1, p2], p3, null, from('s'))
    graph.addChain([p2, p1], p3, 'again', from('t'))
    expect(graph.chainsFor(p3)).toHaveLength(1)
  })
})

describe('GraphRepo areas, tags and examples', () => {
  it('finds an area again by name, ignoring case and spacing', () => {
    const a = graph.ensureArea('Programming')
    expect(a).not.toBeNull()
    expect(graph.ensureArea('programming ')).toBe(a)
    expect(graph.ensureArea('  ')).toBeNull()
  })

  it('renaming an area to an existing name merges the two', () => {
    const s = sessions.createSession('NumPy', 'sonnet')
    const a = graph.ensureArea('Programming')!
    const b = graph.ensureArea('Coding')!
    const x = graph.addProposition('Slices of a NumPy array are views', from(s.id)).id
    const y = graph.addProposition('Fancy indexing returns a copy', from(s.id)).id
    graph.setIdeaFields(x, { areaId: a })
    graph.setIdeaFields(y, { areaId: b })
    graph.renameArea(b, 'programming')
    const areas = graph.areas()
    expect(areas).toHaveLength(1)
    expect(areas[0].count).toBe(2)
    expect(graph.get(x)!.areaId).toBe(graph.get(y)!.areaId)
  })

  it('an old idea reads back with no area, tag or example', () => {
    const s = sessions.createSession('Old', 'sonnet')
    const id = graph.addProposition('An idea from before areas existed', from(s.id)).id
    expect(graph.get(id)).toMatchObject({ example: null, areaId: null, tag: null })
  })

  it('stores an example and tag, and search finds an idea by its tag', () => {
    const s = sessions.createSession('NumPy', 'sonnet')
    const id = graph.addProposition('Broadcasting aligns shapes from the right', from(s.id)).id
    graph.setIdeaFields(id, { tag: 'numpy', example: '(8,1) with (5,) gives (8,5)' })
    expect(graph.get(id)).toMatchObject({ tag: 'numpy', example: '(8,1) with (5,) gives (8,5)' })
    expect(graph.search('numpy', 10).map((p) => p.id)).toContain(id)
    expect(graph.topTags(5)).toEqual(['numpy'])
  })
})

describe('GraphRepo.merge with areas, tags, examples and next ideas', () => {
  const result = (over: Partial<ExtractionResult>): ExtractionResult => ({
    propositions: [],
    reuse: [],
    chains: [],
    next: [],
    learnedNext: [],
    ...over
  })

  it("stores a new idea's area, tag and example", () => {
    const s = sessions.createSession('NumPy', 'sonnet')
    graph.merge(
      result({
        propositions: [
          {
            key: 'p1',
            text: 'Broadcasting aligns shapes from the right',
            example: '(8,1) with (5,) gives (8,5)',
            area: 'Programming',
            tag: ' NumPy '
          }
        ]
      }),
      from(s.id)
    )
    const [idea] = graph.fromSource('session', s.id)
    expect(idea).toMatchObject({ tag: 'numpy', example: '(8,1) with (5,) gives (8,5)' })
    expect(graph.areas()).toMatchObject([{ id: idea.areaId, name: 'Programming', count: 1 }])
  })

  it('a reuse fills an empty example but keeps one already set', () => {
    const s = sessions.createSession('NumPy', 'sonnet')
    const a = graph.addProposition('Slices of an array are views', from(s.id)).id
    const b = graph.addProposition('Fancy indexing returns a copy', from(s.id)).id
    graph.setIdeaFields(b, { example: 'x[[1,2]]' })
    graph.merge(
      result({
        reuse: [
          { key: 'r1', id: a, example: 'x[2:6]' },
          { key: 'r2', id: b, example: 'x[mask]' }
        ]
      }),
      from(s.id)
    )
    expect(graph.get(a)!.example).toBe('x[2:6]')
    expect(graph.get(b)!.example).toBe('x[[1,2]]')
  })

  it('stores a next idea with what it builds on, and removes it once a lesson teaches it', () => {
    const s = sessions.createSession('NumPy', 'sonnet')
    graph.merge(
      result({
        propositions: [{ key: 'p1', text: 'Broadcasting aligns shapes from the right' }],
        next: [{ text: 'Vectorising loops with broadcasting', after: ['p1'], area: 'Programming' }]
      }),
      from(s.id)
    )
    const [n] = graph.nextIdeas()
    expect(n).toMatchObject({ text: 'Vectorising loops with broadcasting', tag: null })
    expect(n.after).toEqual([graph.fromSource('session', s.id)[0].id])
    graph.merge(result({ learnedNext: [n.id] }), from(s.id))
    expect(graph.nextIdeas()).toEqual([])
  })
})

describe('GraphRepo source labels (graph conciseness 2026-12-03)', () => {
  it("labels a lesson by its short name in From and in the map's groups", () => {
    const s = sessions.createSession(
      'I want to learn NumPy and pandas for my extended essay data. Start from arrays.',
      'sonnet'
    )
    sessions.updateSession(s.id, { shortTitle: 'NumPy and pandas basics' })
    const id = graph.addProposition('Basic slices share memory with the array', from(s.id)).id
    expect(graph.provenance(id)[0].label).toBe('NumPy and pandas basics')
    expect(graph.map().groups[0].label).toBe('NumPy and pandas basics')
  })

  it('without a short name, uses the first sentence cut to about 60 characters', () => {
    const s = sessions.createSession(
      'Teach me how the chain rule works when functions are nested three or four levels deep. Then quiz me.',
      'sonnet'
    )
    const id = graph.addProposition('The chain rule multiplies the derivatives', from(s.id)).id
    const label = graph.provenance(id)[0].label
    expect(label).toBe(displayTitle({ title: sessions.getSession(s.id)!.title }))
    expect(label.length).toBeLessThanOrEqual(61)
    expect(graph.map().groups[0].label).toBe(label)
  })
})

describe('GraphRepo names (graph conciseness 2026-12-03)', () => {
  const result = (over: Partial<ExtractionResult>): ExtractionResult => ({
    propositions: [],
    reuse: [],
    chains: [],
    next: [],
    learnedNext: [],
    ...over
  })

  it("stores a new idea's name and a next idea's name, and the map carries them", () => {
    const s = sessions.createSession('NumPy', 'sonnet')
    graph.merge(
      result({
        propositions: [
          { key: 'p1', name: 'Views vs copies', text: 'Basic slices share memory with the array' }
        ],
        next: [{ name: 'Strides', text: 'How strides map indices to memory', after: ['p1'] }]
      }),
      from(s.id)
    )
    const [idea] = graph.fromSource('session', s.id)
    expect(idea.name).toBe('Views vs copies')
    expect(graph.map().ideas[0].name).toBe('Views vs copies')
    expect(graph.nextIdeas()[0].name).toBe('Strides')
    expect(graph.map().next![0].name).toBe('Strides')
  })

  it('a reuse names an unnamed idea but keeps a name already set', () => {
    const s = sessions.createSession('NumPy', 'sonnet')
    const a = graph.addProposition('Slices of an array are views', from(s.id)).id
    const b = graph.addProposition('Fancy indexing returns a copy', from(s.id)).id
    graph.setName(b, 'Fancy indexing')
    graph.merge(
      result({
        reuse: [
          { key: 'r1', id: a, name: 'Views' },
          { key: 'r2', id: b, name: 'Copies' }
        ]
      }),
      from(s.id)
    )
    expect(graph.get(a)!.name).toBe('Views')
    expect(graph.get(b)!.name).toBe('Fancy indexing')
  })

  it('setNextName and setChainNote change what is stored', () => {
    const s = sessions.createSession('NumPy', 'sonnet')
    const a = graph.addProposition('Slices of an array are views', from(s.id)).id
    const b = graph.addProposition('Fancy indexing returns a copy', from(s.id)).id
    const c = graph.addChain([a], b, 'a long note that goes on and on', from(s.id))!
    graph.setChainNote(c.id, 'by contrast')
    expect(graph.chainsFor(a)[0].note).toBe('by contrast')
    graph.addNextIdea({ text: 'How strides map indices to memory', after: [a] }, from(s.id))
    const n = graph.nextIdeas()[0]
    expect(n.name).toBeNull()
    graph.setNextName(n.id, 'Strides')
    expect(graph.nextIdeas()[0].name).toBe('Strides')
  })
})

describe('GraphRepo next ideas', () => {
  it('lists at most 8, leaves out dismissed ones, and drops builds-on ideas that were deleted', () => {
    const s = sessions.createSession('NumPy', 'sonnet')
    const a = graph.addProposition('Slices of an array are views', from(s.id)).id
    const b = graph.addProposition('Fancy indexing returns a copy', from(s.id)).id
    for (let i = 0; i < 10; i++)
      graph.addNextIdea({ text: `A next idea number ${i}`, after: [a, b] }, from(s.id))
    expect(graph.nextIdeas()).toHaveLength(8)
    const first = graph.nextIdeas()[0]
    graph.dismissNext(first.id)
    expect(graph.nextIdeas(20).map((n) => n.id)).not.toContain(first.id)
    graph.deleteProposition(b)
    expect(graph.nextIdeas()[0].after).toEqual([a])
  })

  it('the map carries the next ideas', () => {
    const s = sessions.createSession('NumPy', 'sonnet')
    const a = graph.addProposition('Slices of an array are views', from(s.id)).id
    graph.addNextIdea({ text: 'Memory layout and strides', after: [a] }, from(s.id))
    expect(graph.map().next).toMatchObject([{ text: 'Memory layout and strides', after: [a] }])
  })
})

describe('GraphRepo.applyTidy', () => {
  it('folds several ideas into one concept, keeping sources, the earliest review and outside links', () => {
    const s1 = sessions.createSession('NumPy one', 'sonnet')
    const s2 = sessions.createSession('NumPy two', 'sonnet')
    const a = graph.addProposition('A basic slice is a view', from(s1.id)).id
    const b = graph.addProposition('Writing into a slice changes the original', from(s2.id)).id
    const c = graph.addProposition('Fancy indexing returns a copy', from(s1.id)).id
    const out = graph.addProposition('Use .copy() for independent data', from(s1.id)).id
    graph.addChain([a], b, null, from(s1.id)) // inside the concept: goes
    graph.addChain([c], out, null, from(s1.id)) // to an outside idea: now from the concept
    const reviews = new ReviewsRepo(db)
    const review = db.prepare(
      'INSERT INTO idea_reviews (proposition_id, interval_days, due) VALUES (?, ?, ?)'
    )
    review.run(a, 6, '2026-12-10')
    review.run(b, 2, '2026-12-04')
    const r = graph.applyTidy([
      {
        text: 'Basic slices are views; fancy indexing makes copies',
        example: 'x[2:6] is a view',
        area: 'Programming',
        tag: 'numpy',
        from: [a, b, c]
      }
    ])
    expect(r).toEqual({ before: 4, after: 2 })
    expect(graph.has(b)).toBe(false)
    expect(graph.has(c)).toBe(false)
    const kept = graph.get(a)!
    expect(kept).toMatchObject({
      text: 'Basic slices are views; fancy indexing makes copies',
      example: 'x[2:6] is a view',
      tag: 'numpy'
    })
    expect(
      graph
        .provenance(a)
        .map((p) => p.sourceId)
        .sort()
    ).toEqual([s1.id, s2.id].sort())
    expect(reviews.states().get(a)).toMatchObject({ due: '2026-12-04', intervalDays: 2 })
    const chains = graph.chainsFor(a)
    expect(chains).toHaveLength(1)
    expect(chains[0]).toMatchObject({ premiseIds: [a], conclusionId: out })
  })

  it('leaves the graph as it was when applying fails part-way', () => {
    const s = sessions.createSession('NumPy', 'sonnet')
    const a = graph.addProposition('A basic slice is a view', from(s.id)).id
    const b = graph.addProposition('Fancy indexing returns a copy', from(s.id)).id
    expect(() =>
      graph.applyTidy([
        { text: 'Views and copies in NumPy', example: null, area: null, tag: null, from: [a] },
        { text: 'x', example: null, area: null, tag: null, from: [b, 999] }
      ])
    ).toThrow()
    expect(graph.get(a)!.text).toBe('A basic slice is a view')
    expect(graph.has(b)).toBe(true)
  })
})

describe('GraphRepo.applyTidy, review fixes', () => {
  const C = (text: string, from: number[], example: string | null = null): TidyConcept => ({
    text,
    example,
    area: null,
    tag: null,
    from
  })

  it('a concept worded exactly like an idea in another concept joins that concept, in either order', () => {
    for (const order of ['ab', 'ba']) {
      db = openDatabase(':memory:')
      migrate(db)
      graph = new GraphRepo(db)
      sessions = new SessionsRepo(db)
      const s = sessions.createSession('NumPy', 'sonnet')
      const one = graph.addProposition('Shapes (8,1) and (5,) give (8,5)', from(s.id)).id
      const two = graph.addProposition('Missing dimensions count as 1', from(s.id)).id
      const three = graph.addProposition('Arrays broadcast from the right', from(s.id)).id
      const a = C('Arrays broadcast from the right', [one, two])
      const b = C('Broadcasting stretches size-1 dimensions', [three], 'x[:, None]')
      const r = graph.applyTidy(order === 'ab' ? [a, b] : [b, a])
      expect(r.after).toBe(1)
      const [kept] = graph.allIdeas()
      expect(graph.provenance(kept.id)).toHaveLength(1)
      expect(kept.example).toBe('x[:, None]')
    }
  })

  it('a link from several ideas keeps its other premises when one merges into its conclusion', () => {
    const s = sessions.createSession('NumPy', 'sonnet')
    const a = graph.addProposition('axis=k collapses dimension k', from(s.id)).id
    const b = graph.addProposition('Broadcasting aligns shapes from the right', from(s.id)).id
    const c = graph.addProposition('keepdims keeps the axis with size 1', from(s.id)).id
    graph.addChain([a, b], c, null, from(s.id))
    graph.applyTidy([C('Reducing along an axis removes it; keepdims keeps it', [a, c])])
    expect(graph.allLinks()).toEqual([{ source: b, target: a }])
  })

  it('the earliest review day wins even when one idea only has its first-week day', () => {
    const s = sessions.createSession('NumPy', 'sonnet')
    const a = graph.addProposition('A basic slice is a view', from(s.id)).id
    const b = graph.addProposition('Writing into a slice changes the original', from(s.id)).id
    db.prepare(
      'INSERT INTO idea_reviews (proposition_id, interval_days, due) VALUES (?, ?, ?)'
    ).run(b, 60, '2027-06-01')
    graph.applyTidy([C('Basic slices are views', [a, b])])
    const reviews = new ReviewsRepo(db)
    expect(reviews.dues().get(a)! < '2027-01-01').toBe(true)
  })

  it('keeps an example the idea already had when the concept brings none', () => {
    const s = sessions.createSession('NumPy', 'sonnet')
    const a = graph.addProposition('A basic slice is a view', from(s.id)).id
    graph.setIdeaFields(a, { example: 'x[2:6]' })
    graph.applyTidy([C('Basic slices are views', [a])])
    expect(graph.get(a)!.example).toBe('x[2:6]')
  })
})

describe('GraphRepo next ideas, review fixes', () => {
  it('a next idea is no longer suggested once the graph holds the same idea', () => {
    const s = sessions.createSession('NumPy', 'sonnet')
    graph.addNextIdea({ text: 'Memory layout and strides', after: [] }, from(s.id))
    graph.addProposition('Memory layout and strides', from(s.id))
    expect(graph.nextIdeas()).toEqual([])
  })
})

describe('GraphRepo naming retries (leftovers 2026-12-03)', () => {
  it('unnamed leaves out ideas already offered for naming', () => {
    const s = sessions.createSession('NumPy', 'sonnet')
    const a = graph.addProposition('Views share memory', from(s.id)).id
    const b = graph.addProposition('Copies do not', from(s.id)).id
    graph.markNameTried([a], [])
    expect(graph.unnamed().ideas.map((p) => p.id)).toEqual([b])
  })

  it('applyNames never overwrites a name set meanwhile', () => {
    const s = sessions.createSession('NumPy', 'sonnet')
    const a = graph.addProposition('Views share memory', from(s.id)).id
    graph.setName(a, 'Mine')
    graph.applyNames({ ideas: new Map([[a, 'Theirs']]), next: new Map(), notes: new Map() })
    expect(graph.get(a)?.name).toBe('Mine')
  })

  it("tidy-up clears the kept idea's name when others fold into it", () => {
    const s = sessions.createSession('NumPy', 'sonnet')
    const a = graph.addProposition('A basic slice is a view', from(s.id)).id
    const b = graph.addProposition('Writing into a slice changes the original', from(s.id)).id
    const c = graph.addProposition('Fancy indexing returns a copy', from(s.id)).id
    for (const [id, name] of [
      [a, 'Views'],
      [b, 'Writes'],
      [c, 'Fancy indexing']
    ] as const)
      graph.setName(id, name)
    graph.markNameTried([a, b, c], [])
    const concept = (text: string, ids: number[]): TidyConcept => ({
      text,
      example: null,
      area: null,
      tag: null,
      from: ids
    })
    graph.applyTidy([
      concept('Basic slices are views that share memory', [a, b]),
      concept('Fancy indexing returns a copy of the data', [c])
    ])
    expect(graph.get(a)?.name ?? null).toBeNull()
    expect(graph.unnamed().ideas.map((p) => p.id)).toContain(a)
    expect(graph.get(c)?.name).toBe('Fancy indexing')
  })
})
