import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import {
  BackendError,
  type ModelBackend,
  type TurnRequest
} from '../../src/main/engine/model-backend'
import { DemoBuilder } from '../../src/main/engine/demo-builder'
import { visualSkill } from '../../src/main/engine/visual-skills'
import type { Demo } from '../../src/core/types'
import type { TurnUpdate } from '../../src/shared/ipc'

let repo: SessionsRepo
let updates: TurnUpdate[]
beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  repo = new SessionsRepo(db)
  updates = []
})

type Fake = ModelBackend & { calls: TurnRequest[] }
/** Replies in order; a function runs first and may throw. */
const replying = (...replies: Array<string | (() => string)>): Fake => {
  const calls: TurnRequest[] = []
  return {
    calls,
    async runTurn(req) {
      calls.push(req)
      const r = replies[calls.length - 1]
      if (r === undefined) throw new Error('called once too often')
      req.onText(typeof r === 'string' ? r : r())
      return { sessionId: 'demo' }
    }
  }
}
const script = (name: string): string => `\`\`\`js\nvisual({ name: '${name}' })\n\`\`\``

const builder = (
  backend: ModelBackend,
  check: (html: string, facts: number) => Promise<string[]> = async () => []
): DemoBuilder =>
  new DemoBuilder({ repo, backend, check, emit: (u) => updates.push(u), language: () => 'en' })

function asked(over: Partial<Demo> = {}): Demo {
  const s = repo.createSession('Machine learning basics', 'sonnet')
  const m = repo.appendMessage(s.id, 'teacher', 'A slice keeps a range.')
  return repo.addDemo({
    sessionId: s.id,
    messageSeq: m.seq,
    title: 'Slicing',
    brief: 'drag across a 5 by 6 array',
    skill: 'programming',
    facts: ['a[1:3] has 2 rows', 'a[:, 1] has shape (5,)'],
    ...over
  })
}

describe('building a visual', () => {
  it('asks once, with the skill, the lesson and the facts, and stores a page made of the parts', async () => {
    const d = asked()
    const backend = replying(script('one'))
    const check = vi.fn(async () => [])
    await builder(backend, check).build(d.id)

    expect(backend.calls).toHaveLength(1)
    const call = backend.calls[0]
    expect(call).toMatchObject({ toolless: true, model: 'sonnet', job: { kind: 'demo' } })
    expect(call.systemPrompt).toContain(visualSkill('programming').body)
    expect(call.systemPrompt).not.toContain(visualSkill('how-things-work').body)
    for (const part of [
      'Machine learning basics',
      'A slice keeps a range.',
      'drag across a 5 by 6 array',
      ...d.facts!
    ])
      expect(call.text).toContain(part)

    const html = repo.getDemoHtml(d.id)!
    expect(html).toContain("visual({ name: 'one' })")
    expect(html).toContain('window.visual =') // the kit travels inside the page
    expect(check).toHaveBeenCalledWith(html, 2)
    expect(repo.getDemo(d.id)!.status).toBe('done')
    expect(updates).toHaveLength(1)
    expect(updates[0]).toMatchObject({ kind: 'demo', data: { id: d.id, status: 'done' } })
  })

  it('sends a page with problems back once, with its script and the problems', async () => {
    const d = asked()
    const backend = replying(script('one'), script('two'))
    const check = async (html: string): Promise<string[]> =>
      html.includes("'one'") ? ['On step 3: x is not defined'] : []
    await builder(backend, check).build(d.id)
    expect(backend.calls).toHaveLength(2)
    expect(backend.calls[1].text).toContain("visual({ name: 'one' })")
    expect(backend.calls[1].text).toContain('On step 3: x is not defined')
    expect(backend.calls[1].text).toContain('drag across a 5 by 6 array')
    expect(repo.getDemoHtml(d.id)).toContain("'two'")
    expect(repo.getDemo(d.id)!.status).toBe('done')
  })

  it.each([
    ['still has problems', replying(script('one'), script('two'))],
    ['has no script', replying('Sorry.', 'Sorry again.')]
  ])('gives up after the second try when the page %s', async (_, backend) => {
    const d = asked()
    await builder(backend, async () => ['blank']).build(d.id)
    expect((backend as Fake).calls).toHaveLength(2)
    expect(repo.getDemo(d.id)).toMatchObject({ status: 'error' })
    expect(repo.getDemo(d.id)!.error).toContain("couldn't be made")
    expect(repo.getDemoHtml(d.id)).toBeNull()
  })

  it('a reply with no script also gets the one second try', async () => {
    const d = asked()
    await builder(replying('Sorry.', script('two'))).build(d.id)
    expect(repo.getDemo(d.id)!.status).toBe('done')
  })

  it("doesn't try again when there was no answer, or when the check itself breaks", async () => {
    const silent = replying(() => {
      throw new Error('offline')
    })
    const a = asked()
    await builder(silent).build(a.id)
    expect(silent.calls).toHaveLength(1)
    expect(repo.getDemo(a.id)!.status).toBe('error')

    const fine = replying(script('one'))
    const b = asked()
    await builder(fine, () => Promise.reject(new Error('no window'))).build(b.id)
    expect(fine.calls).toHaveLength(1)
    expect(repo.getDemo(b.id)!.status).toBe('error')
  })

  it('a visual with no skill or facts, from before there were any, still builds', async () => {
    const d = asked({ skill: undefined, facts: undefined })
    const backend = replying(script('one'))
    await builder(backend).build(d.id)
    expect(backend.calls[0].systemPrompt).toContain(visualSkill('how-things-work').body)
    expect(repo.getDemo(d.id)!.status).toBe('done')
  })
})

describe('a lesson that goes away meanwhile', () => {
  it('spends nothing more once the visual is gone after the first call', async () => {
    const d = asked()
    const backend = replying(() => {
      repo.deleteSession(d.sessionId)
      return script('one')
    })
    const check = vi.fn(async () => ['blank'])
    await builder(backend, check).build(d.id)
    expect(check).not.toHaveBeenCalled()
    expect(backend.calls).toHaveLength(1)
    expect(updates).toEqual([])
  })

  it('spends nothing more once it is gone after the check', async () => {
    const d = asked()
    const backend = replying(script('one'))
    await builder(backend, async () => {
      repo.deleteSession(d.sessionId)
      return ['blank']
    }).build(d.id)
    expect(backend.calls).toHaveLength(1)
    expect(updates).toEqual([])
  })
})

describe('trying again', () => {
  it('builds a failed visual afresh, and shows it as building meanwhile', async () => {
    const d = asked()
    repo.updateDemo(d.id, { status: 'error', error: 'no' })
    await builder(replying(script('one'))).retry(d.id)
    expect(updates.map((u) => (u.data as Demo).status)).toEqual(['pending', 'done'])
    expect(repo.getDemo(d.id)!.error).toBeUndefined()
  })

  it('does nothing for a visual that is finished, being built or gone', async () => {
    const backend = replying()
    const done = asked()
    repo.updateDemo(done.id, { status: 'done', html: 'x' })
    const pending = asked()
    for (const id of [done.id, pending.id, 'gone']) await builder(backend).retry(id)
    expect(backend.calls).toHaveLength(0)
    expect(updates).toEqual([])
  })

  it('two quick presses start one build', async () => {
    const d = asked()
    repo.updateDemo(d.id, { status: 'error', error: 'no' })
    const backend = replying(script('one'))
    const b = builder(backend)
    await Promise.all([b.retry(d.id), b.retry(d.id)])
    expect(backend.calls).toHaveLength(1)
  })
})

describe('visuals made with the plan', () => {
  const planned = (titles: string[]): Demo[] => {
    const s = repo.createSession('Slicing arrays', 'sonnet')
    repo.updateSession(s.id, {
      probe: {
        goal: 'g',
        strands: [
          {
            name: 'Lists',
            floor: 'indexes a list',
            ceiling: 'slices with a step',
            misconceptions: ['the end is included'],
            buildFrom: 'b'
          }
        ]
      },
      plan: titles.map((title, i) => ({ id: `n${i}`, title, dependsOn: [], status: 'todo' }))
    })
    return titles.map((title, i) =>
      repo.addDemo({ sessionId: s.id, messageSeq: 1, nodeId: `n${i}`, title, brief: 'b' })
    )
  }
  const status = (d: Demo): string => repo.getDemo(d.id)!.status

  it('are built one at a time, in order, whether or not one fails', async () => {
    const demos = planned(['First', 'Second', 'Third'])
    const running: string[] = []
    let most = 0
    const backend: ModelBackend = {
      async runTurn(req) {
        const title = /Title: (\w+)/.exec(req.text)![1]
        running.push(title)
        most = Math.max(most, running.length)
        await new Promise((r) => setTimeout(r, 2))
        running.pop()
        if (title === 'First') throw new BackendError('stopped', 'He pressed Stop')
        req.onText(script(title))
        return { sessionId: 'x' }
      }
    }
    const b = builder(backend)
    b.queue(demos.slice(0, 2).map((d) => d.id))
    b.queue(demos.map((d) => d.id)) // asking again adds only what is new
    await vi.waitFor(() => expect(demos.map(status)).toEqual(['error', 'done', 'done']))
    expect(most).toBe(1)
    expect(updates.map((u) => (u.data as Demo).title)).toEqual(['First', 'Second', 'Third'])
  })

  it('a call that gets no answer loses none of them: they wait for the next turn', async () => {
    const demos = planned(['First', 'Second'])
    const offline = replying(
      () => {
        throw new BackendError('network', 'offline')
      },
      script('a'),
      script('b')
    )
    const b = builder(offline)
    b.queue(demos.map((d) => d.id))
    await vi.waitFor(() => expect(offline.calls).toHaveLength(1))
    await new Promise((r) => setTimeout(r, 5))
    expect(demos.map(status)).toEqual(['pending', 'pending'])
    expect(offline.calls).toHaveLength(1) // the rest would only fail the same way
    b.queue(demos.map((d) => d.id))
    await vi.waitFor(() => expect(demos.map(status)).toEqual(['done', 'done']))
  })

  it('one already in the lesson says so when its call gets no answer, so he can try again', async () => {
    const [first] = planned(['First'])
    repo.showDemo(first.id, 1)
    await builder(
      replying(() => {
        throw new BackendError('network', 'offline')
      })
    ).build(first.id)
    expect(status(first)).toBe('error')
  })

  it('closing the app starts nothing more and leaves the rest waiting', async () => {
    const demos = planned(['First', 'Second'])
    let stop = (): void => undefined
    const calls: string[] = []
    const b = builder({
      runTurn: (req) =>
        new Promise((_, reject) => {
          calls.push(req.text)
          stop = () => reject(new BackendError('stopped', 'stopped'))
        })
    })
    b.queue(demos.map((d) => d.id))
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    b.close()
    stop()
    await new Promise((r) => setTimeout(r, 5))
    expect(demos.map(status)).toEqual(['pending', 'pending'])
    expect(calls).toHaveLength(1)
  })

  it('know the plan and what the learner holds, as there is no lesson text yet', async () => {
    const [, second] = planned(['Indexing', 'Slicing'])
    const backend = replying(script('one'))
    await builder(backend).build(second.id)
    for (const part of ['Indexing', 'indexes a list', 'the end is included'])
      expect(backend.calls[0].text).toContain(part)
    expect(backend.calls[0].text).not.toContain('The lesson text')
  })

  it('one that is shown before its turn comes is built at once, and only once', async () => {
    const demos = planned(['First', 'Second'])
    const backend = replying(script('a'), script('b'))
    const b = builder(backend)
    b.queue(demos.map((d) => d.id))
    await b.build(demos[1].id)
    await vi.waitFor(() => expect(demos.map(status)).toEqual(['done', 'done']))
    expect(backend.calls).toHaveLength(2)
  })
})
