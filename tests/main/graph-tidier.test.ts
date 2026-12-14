import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { GraphRepo } from '../../src/main/db/graph-repo'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { GraphTidier } from '../../src/main/engine/graph-tidier'
import type { ModelBackend, TurnRequest } from '../../src/main/engine/model-backend'

class Fake implements ModelBackend {
  calls: TurnRequest[] = []
  constructor(private reply: (req: TurnRequest) => string) {}
  async runTurn(req: TurnRequest): Promise<{ sessionId: string }> {
    this.calls.push(req)
    req.onText(this.reply(req))
    return { sessionId: 'x' }
  }
}

let graph: GraphRepo
let lessonId: string

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  graph = new GraphRepo(db)
  lessonId = new SessionsRepo(db).createSession('NumPy', 'sonnet').id
})

const add = (text: string): number =>
  graph.addProposition(text, { kind: 'session', sourceId: lessonId }).id

describe('GraphTidier', () => {
  it('asks Sonnet once, toolless, with every idea and link, and returns the preview', async () => {
    const a = add('A basic slice is a view')
    const b = add('Fancy indexing returns a copy')
    graph.addChain([a], b, null, { kind: 'session', sourceId: lessonId })
    const backend = new Fake(
      () =>
        '```json\n' +
        JSON.stringify({
          concepts: [{ text: 'Views and copies in NumPy', area: 'Programming', from: [a, b] }]
        }) +
        '\n```'
    )
    const preview = await new GraphTidier({ graph, backend, systemPrompt: 'TIDY' }).preview()
    expect(backend.calls).toHaveLength(1)
    expect(backend.calls[0]).toMatchObject({
      model: 'sonnet',
      toolless: true,
      job: { kind: 'tidy' }
    })
    expect(backend.calls[0].text).toContain(`${a}: A basic slice is a view`)
    expect(backend.calls[0].text).toContain(`${a} → ${b}`)
    expect(preview).toEqual({
      before: 2,
      concepts: [
        {
          text: 'Views and copies in NumPy',
          example: null,
          area: 'Programming',
          tag: null,
          from: [a, b]
        }
      ]
    })
  })

  it('tidies a big graph in batches of 80 ideas', async () => {
    for (let i = 0; i < 170; i++) add(`Idea number ${i} about arrays`)
    const backend = new Fake((req) => {
      const first = Number(/^(\d+): /m.exec(req.text)![1])
      return (
        '```json\n' +
        JSON.stringify({ concepts: [{ text: 'One concept per batch', from: [first] }] }) +
        '\n```'
      )
    })
    const preview = await new GraphTidier({ graph, backend, systemPrompt: 'TIDY' }).preview()
    expect(backend.calls).toHaveLength(3)
    expect(preview.concepts).toHaveLength(3)
  })

  it('says plainly when the reply cannot be used', async () => {
    add('A basic slice is a view')
    const backend = new Fake(() => 'No json here.')
    await expect(
      new GraphTidier({ graph, backend, systemPrompt: 'TIDY' }).preview()
    ).rejects.toThrow(/json/)
  })
})
