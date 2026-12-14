import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { GraphRepo } from '../../src/main/db/graph-repo'
import { CardsRepo } from '../../src/main/db/cards-repo'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { GraphCuer } from '../../src/main/engine/graph-cuer'
import type { Db } from '../../src/main/db/connection'
import type { ModelBackend, TurnRequest } from '../../src/main/engine/model-backend'
import { makeI18n } from '../../src/shared/i18n'
import { setMainI18n } from '../../src/main/language/i18n'

class Fake implements ModelBackend {
  calls: TurnRequest[] = []
  constructor(private reply: (req: TurnRequest) => string | Error | Promise<string>) {}
  async runTurn(req: TurnRequest): Promise<{ sessionId: string }> {
    this.calls.push(req)
    const r = await this.reply(req)
    if (r instanceof Error) throw r
    req.onText(r)
    return { sessionId: 'x' }
  }
}

const json = (o: unknown): string => '```json\n' + JSON.stringify(o) + '\n```'

let db: Db
let graph: GraphRepo
let cards: CardsRepo
let lessonId: string
const add = (text: string, name?: string): number => {
  const p = graph.addProposition(text, { kind: 'session', sourceId: lessonId })
  if (name) db.prepare('UPDATE propositions SET name = ? WHERE id = ?').run(name, p.id)
  return p.id
}
const row = (id: number): { cue: string | null; cue_tried_at: string | null } =>
  db.prepare('SELECT cue, cue_tried_at FROM propositions WHERE id = ?').get(id) as {
    cue: string | null
    cue_tried_at: string | null
  }

beforeEach(() => {
  setMainI18n(makeI18n('en'))
  db = openDatabase(':memory:')
  migrate(db)
  graph = new GraphRepo(db)
  cards = new CardsRepo(db)
  lessonId = new SessionsRepo(db).createSession('NumPy', 'sonnet').id
})

describe('GraphCuer.run', () => {
  it('writes the cues the reply gives and marks the batch offered', async () => {
    const a = add('Basic slices share memory with the array', 'Views vs copies')
    const b = add('Broadcasting aligns shapes from the right')
    const c = add('NaN-aware functions skip missing values')
    const backend = new Fake(() =>
      json({
        cues: [
          { id: a, cue: 'Why can changing a slice change the original array?' },
          { id: b, cue: 'How does NumPy line up arrays of different shapes?' }
        ]
      })
    )
    await new GraphCuer({ cards, backend, systemPrompt: 'CUE' }).run()
    expect(backend.calls).toHaveLength(1)
    expect(backend.calls[0]).toMatchObject({
      systemPrompt: 'CUE',
      model: 'haiku',
      effort: 'low',
      toolless: true,
      resumeId: null,
      job: { kind: 'cue', label: 'writing flashcard questions' }
    })
    expect(backend.calls[0].text).toContain(
      `${a}: Views vs copies | Basic slices share memory with the array`
    )
    expect(backend.calls[0].text).toContain(`${b}: Broadcasting aligns shapes from the right`)
    expect(row(a).cue).toBe('Why can changing a slice change the original array?')
    expect(row(b).cue).toBe('How does NumPy line up arrays of different shapes?')
    expect(row(c).cue).toBeNull()
    for (const id of [a, b, c]) expect(row(id).cue_tried_at).not.toBeNull()
  })

  it('a cue that gives the answer away is not saved', async () => {
    const a = add('Basic slices share memory with the array')
    const backend = new Fake(() =>
      json({ cues: [{ id: a, cue: 'Do basic slices share memory with the array?' }] })
    )
    await new GraphCuer({ cards, backend }).run()
    expect(row(a).cue).toBeNull()
    expect(row(a).cue_tried_at).not.toBeNull()
  })

  it('a failed call changes nothing and the next run tries again', async () => {
    const a = add('Broadcasting aligns shapes from the right')
    let fail = true
    const backend = new Fake(() =>
      fail
        ? new Error('Claude is busy')
        : json({ cues: [{ id: a, cue: 'How does NumPy line up arrays of different shapes?' }] })
    )
    const cuer = new GraphCuer({ cards, backend })
    await expect(cuer.run()).rejects.toThrow('Claude is busy')
    expect(row(a).cue_tried_at).toBeNull()
    fail = false
    await cuer.run()
    expect(row(a).cue).toBe('How does NumPy line up arrays of different shapes?')
  })

  it('works in batches of 40', async () => {
    for (let i = 0; i < 45; i++) add(`Idea number ${i} about arrays`)
    const backend = new Fake(() => json({ cues: [] }))
    await new GraphCuer({ cards, backend }).run()
    expect(backend.calls).toHaveLength(2)
    const lines = (r: TurnRequest): number =>
      r.text.split('\n').filter((l) => /^\d+: /.test(l)).length
    expect(lines(backend.calls[0])).toBe(40)
    expect(lines(backend.calls[1])).toBe(5)
  })

  it('ideas already cued or offered are not asked again', async () => {
    const a = add('Broadcasting aligns shapes from the right')
    const backend = new Fake(() =>
      json({ cues: [{ id: a, cue: 'How does NumPy line up arrays of different shapes?' }] })
    )
    const cuer = new GraphCuer({ cards, backend })
    await cuer.run()
    await cuer.run()
    expect(backend.calls).toHaveLength(1)
  })

  it('an edited idea is offered again', async () => {
    const a = add('Broadcasting aligns shapes from the right')
    const backend = new Fake(() =>
      json({ cues: [{ id: a, cue: 'How does NumPy line up arrays of different shapes?' }] })
    )
    const cuer = new GraphCuer({ cards, backend })
    await cuer.run()
    graph.updateProposition(a, 'Broadcasting stretches size-1 axes to match')
    await cuer.run()
    expect(backend.calls).toHaveLength(2)
    expect(backend.calls[1].text).toContain(`${a}: Broadcasting stretches size-1 axes to match`)
  })
})

describe('GraphCuer fixes', () => {
  it('the real prompt asks for English, not the idea’s language', async () => {
    add('Broadcasting aligns shapes from the right')
    const backend = new Fake(() => json({ cues: [] }))
    await new GraphCuer({ cards, backend }).run()
    const prompt = backend.calls[0].systemPrompt
    expect(prompt).toMatch(/in English unless/i)
    expect(prompt).not.toMatch(/language of the idea/i)
    expect(prompt).toContain('7: Ionic compounds | Ionic compounds conduct electricity')
  })

  it('an idea edited while its batch is with the model gets no stale cue and is asked again', async () => {
    const a = add('Broadcasting aligns shapes from the right')
    const b = add('NaN-aware functions skip missing values')
    const backend = new Fake((req) => {
      if (backend.calls.length === 1)
        graph.updateProposition(a, 'Broadcasting stretches size-1 axes')
      return (
        json({
          cues: [
            { id: a, cue: 'How does NumPy line up arrays of different shapes?' },
            { id: b, cue: 'How do aggregate functions treat gaps in the data?' }
          ]
        }) + (req ? '' : '')
      )
    })
    await new GraphCuer({ cards, backend }).run()
    expect(backend.calls).toHaveLength(2)
    expect(backend.calls[1].text).toContain(`${a}: Broadcasting stretches size-1 axes`)
    expect(backend.calls[1].text).not.toContain(`${b}:`)
    expect(row(b).cue).toBe('How do aggregate functions treat gaps in the data?')
  })

  it('a reply that never parses marks its batch offered, still throws, and later ideas get cues', async () => {
    const first = add('Idea number 0 about arrays')
    for (let i = 1; i < 40; i++) add(`Idea number ${i} about arrays`)
    const late = add('Broadcasting aligns shapes from the right')
    const backend = new Fake(() =>
      backend.calls.length === 1
        ? 'sorry, no json here'
        : json({ cues: [{ id: late, cue: 'How does NumPy line up arrays of different shapes?' }] })
    )
    const cuer = new GraphCuer({ cards, backend })
    await expect(cuer.run()).rejects.toThrow()
    expect(row(first).cue_tried_at).not.toBeNull()
    expect(row(late).cue_tried_at).toBeNull()
    await cuer.run()
    expect(backend.calls).toHaveLength(2)
    expect(row(late).cue).toBe('How does NumPy line up arrays of different shapes?')
  })
})

describe('GraphCuer.soon', () => {
  it('a soon() after the last uncued() read but before running clears causes one more run', async () => {
    const a = add('Broadcasting aligns shapes from the right')
    let late = 0
    const backend = new Fake(() => json({ cues: [] }))
    const cards2 = new Proxy(cards, {
      get(t, k, r) {
        if (k !== 'uncued') return Reflect.get(t, k, r)
        return (n: number) => {
          const out = t.uncued(n)
          // The final, empty read: a new idea and a soon() arrive right after it.
          if (!out.length && late++ === 0) {
            add('NaN-aware functions skip missing values')
            void cuer.soon()
          }
          return out
        }
      }
    })
    const cuer = new GraphCuer({ cards: cards2, backend })
    await cuer.soon()
    expect(backend.calls).toHaveLength(2)
    expect(backend.calls[0].text).toContain(`${a}:`)
  })

  it('during a run runs once more after, and never rejects', async () => {
    const a = add('Broadcasting aligns shapes from the right')
    let release: () => void = () => undefined
    const gate = new Promise<void>((r) => (release = r))
    const backend = new Fake(async (req) => {
      if (req.text.includes(`${a}:`) && backend.calls.length === 1) await gate
      return json({ cues: [] })
    })
    const cuer = new GraphCuer({ cards, backend })
    const first = cuer.soon()
    await Promise.resolve()
    const b = add('NaN-aware functions skip missing values')
    const second = cuer.soon()
    const third = cuer.soon()
    release()
    await Promise.all([first, second, third])
    expect(backend.calls).toHaveLength(2)
    expect(backend.calls[1].text).toContain(`${b}:`)
  })

  it('resolves when its run throws', async () => {
    add('Broadcasting aligns shapes from the right')
    const backend = new Fake(() => new Error('Claude is busy'))
    await expect(new GraphCuer({ cards, backend }).soon()).resolves.toBeUndefined()
  })
})
