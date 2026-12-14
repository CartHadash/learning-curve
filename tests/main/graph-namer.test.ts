import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { GraphRepo } from '../../src/main/db/graph-repo'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { GraphNamer } from '../../src/main/engine/graph-namer'
import type { ModelBackend, TurnRequest } from '../../src/main/engine/model-backend'
import { makeI18n } from '../../src/shared/i18n'
import { setMainI18n } from '../../src/main/language/i18n'

class Fake implements ModelBackend {
  calls: TurnRequest[] = []
  constructor(private reply: (req: TurnRequest) => string | Error) {}
  async runTurn(req: TurnRequest): Promise<{ sessionId: string }> {
    this.calls.push(req)
    const r = this.reply(req)
    if (r instanceof Error) throw r
    req.onText(r)
    return { sessionId: 'x' }
  }
}

const json = (o: unknown): string => '```json\n' + JSON.stringify(o) + '\n```'

let graph: GraphRepo
let lessonId: string
const add = (text: string): number =>
  graph.addProposition(text, { kind: 'session', sourceId: lessonId }).id

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  graph = new GraphRepo(db)
  lessonId = new SessionsRepo(db).createSession('NumPy', 'sonnet').id
})

describe('GraphNamer.backfill', () => {
  it('names what the reply names, shortens the long note, and is then done', async () => {
    const a = add('Basic slices share memory with the array')
    const b = add('Broadcasting aligns shapes from the right')
    const c = add('NaN-aware functions skip missing values')
    const chain = graph.addChain(
      [a],
      b,
      'because the slice and the array point at the same memory so writes show',
      { kind: 'session', sourceId: lessonId }
    )!
    const backend = new Fake(() =>
      json({
        ideas: [
          { id: a, name: 'Views vs copies' },
          { id: b, name: 'Broadcasting' }
        ],
        notes: [{ id: chain.id, note: 'they share memory' }]
      })
    )
    await new GraphNamer({ graph, backend, systemPrompt: 'NAME' }).backfill()
    expect(backend.calls).toHaveLength(1)
    expect(backend.calls[0]).toMatchObject({
      model: 'haiku',
      effort: 'low',
      toolless: true,
      job: { kind: 'name', label: 'naming the ideas in your graph' }
    })
    expect(backend.calls[0].text).toContain(`${c}: NaN-aware functions skip missing values`)
    expect(graph.get(a)!.name).toBe('Views vs copies')
    expect(graph.get(b)!.name).toBe('Broadcasting')
    expect(graph.get(c)!.name).toBeNull()
    expect(graph.chainsFor(a)[0].note).toBe('they share memory')
    expect(graph.namesDone()).toBe(true)
  })

  it('a failed call changes nothing and the next launch tries again', async () => {
    const a = add('Basic slices share memory with the array')
    let fail = true
    const backend = new Fake(() =>
      fail ? new Error('Claude is busy') : json({ ideas: [{ id: a, name: 'Views vs copies' }] })
    )
    const namer = new GraphNamer({ graph, backend, systemPrompt: 'NAME' })
    await expect(namer.backfill()).rejects.toThrow('Claude is busy')
    expect(graph.get(a)!.name).toBeNull()
    expect(graph.namesDone()).toBe(false)
    fail = false
    await namer.backfill()
    expect(backend.calls).toHaveLength(2)
    expect(graph.get(a)!.name).toBe('Views vs copies')
  })

  it('a reply with no json names nothing and leaves the backfill to retry', async () => {
    const a = add('Basic slices share memory with the array')
    const backend = new Fake(() => 'I could not do that.')
    await expect(new GraphNamer({ graph, backend }).backfill()).rejects.toThrow(/json/i)
    expect(graph.get(a)!.name).toBeNull()
    expect(graph.namesDone()).toBe(false)
  })

  it('makes no call when nothing needs a name', async () => {
    const backend = new Fake(() => json({}))
    await new GraphNamer({ graph, backend }).backfill()
    expect(backend.calls).toHaveLength(0)
    expect(graph.namesDone()).toBe(true)
  })

  it('names an idea created after the first pass', async () => {
    const backend = new Fake(() => json({}))
    await new GraphNamer({ graph, backend }).backfill()
    const id = add('Basic slices share memory with the array')
    await new GraphNamer({ graph, backend }).backfill()
    expect(backend.calls).toHaveLength(1)
    expect(backend.calls[0].text).toContain(`${id}: Basic slices share memory with the array`)
  })

  it('offers each idea once: a refused name is not asked again', async () => {
    const id = add('Basic slices share memory with the array')
    const backend = new Fake(() =>
      json({ ideas: [{ id, name: 'Far too many words for any short name' }] })
    )
    await new GraphNamer({ graph, backend }).backfill()
    expect(graph.get(id)?.name ?? null).toBeNull()
    await new GraphNamer({ graph, backend }).backfill()
    expect(backend.calls).toHaveLength(1)
  })

  it('a name he cleared stays cleared', async () => {
    const id = add('Basic slices share memory with the array')
    graph.setName(id, 'Slices')
    graph.setName(id, null)
    const backend = new Fake(() => json({ ideas: [{ id, name: 'Slices' }] }))
    await new GraphNamer({ graph, backend }).backfill()
    expect(backend.calls).toHaveLength(0)
    expect(graph.get(id)?.name ?? null).toBeNull()
  })

  it('sends long notes only in the first pass', async () => {
    const a = add('Basic slices share memory with the array')
    const b = add('Broadcasting aligns shapes from the right')
    graph.setName(a, 'Views')
    graph.setName(b, 'Broadcasting')
    graph.markNamesDone()
    graph.addChain(
      [a],
      b,
      'because the slice and the array point at the same memory so writes show',
      {
        kind: 'session',
        sourceId: lessonId
      }
    )
    const backend = new Fake(() => json({}))
    await new GraphNamer({ graph, backend }).backfill()
    expect(backend.calls).toHaveLength(0)
  })

  it('asks 80 items at a time', async () => {
    for (let i = 0; i < 100; i++) add(`An idea about arrays number ${i}`)
    const backend = new Fake(() => json({}))
    await new GraphNamer({ graph, backend }).backfill()
    expect(backend.calls).toHaveLength(2)
  })
})

describe('GraphNamer in Russian (Russian version 2026-12-03)', () => {
  afterEach(() => setMainI18n(makeI18n('en')))

  it('names its job in the language of the moment it starts', async () => {
    add('Basic slices share memory with the array')
    const backend = new Fake(() => json({}))
    await new GraphNamer({ graph, backend }).backfill()
    expect(backend.calls[0].job.label).toBe('naming the ideas in your graph')

    add('Broadcasting aligns shapes from the right')
    setMainI18n(makeI18n('ru'))
    const later = new Fake(() => json({}))
    await new GraphNamer({ graph, backend: later }).backfill()
    expect(later.calls[0].job.label).toBe('подбор названий для идей в графе знаний')
  })
})
