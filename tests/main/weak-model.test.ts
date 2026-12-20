/** The weak-model rule: projects on a local model (v0.3.0 design §4). */
import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { ProjectRepo } from '../../src/main/db/project-repo'
import type { ModelBackend, TurnRequest } from '../../src/main/engine/model-backend'
import { TurnRunner, weakReminder } from '../../src/main/engine/turn-runner'
import type { TurnUpdate } from '../../src/shared/ipc'

type Step = (req: TurnRequest) => Promise<{ sessionId: string }>
class FakeBackend implements ModelBackend {
  calls: TurnRequest[] = []
  script: Step[] = []
  async runTurn(req: TurnRequest): Promise<{ sessionId: string }> {
    this.calls.push(req)
    const step = this.script.shift()
    if (!step) throw new Error('FakeBackend: no scripted step left')
    return step(req)
  }
}

const SOLUTION = 'def total(rows):\n    return sum(rows)\n'
const reply =
  (text: string): Step =>
  async (req) => {
    req.onText(text)
    return { sessionId: 'sdk' }
  }
const posesCheck: Step = async (req) => {
  await req.onToolCall('ask_check', {
    words: 'Your turn: write total() in report.py.',
    kind: 'code',
    prompt: 'Write total(rows) in report.py.',
    code: {
      language: 'python',
      file: 'report.py',
      io_tests: [{ name: 'sums the rows', input: '', expected: '6', match: 'exact' }]
    }
  })
  return { sessionId: 'sdk' }
}

let repo: SessionsRepo
let projects: ProjectRepo
let backend: FakeBackend
let updates: TurnUpdate[]
let local: boolean
let runner: TurnRunner

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  repo = new SessionsRepo(db)
  projects = new ProjectRepo(db)
  backend = new FakeBackend()
  updates = []
  local = true
  runner = new TurnRunner({
    repo,
    backend,
    emit: (u) => updates.push(u),
    systemPrompt: 'SYSTEM',
    projects,
    isLocal: () => local,
    // The hidden test passes only when total() really sums.
    runProject: async (r) => {
      const ok = r.files.find((f) => f.path === 'report.py')!.content.includes('sum(rows)')
      return {
        output: ok ? '6\n' : '',
        ok,
        timedOut: false,
        ms: 1,
        tests: r.tests!.map((t) => ({ name: t.name, ok }))
      }
    }
  })
})

/** A Python project being taught, on its piece "Totals". */
function project(isProject = true): string {
  const s = repo.createSession('A sales report', 'sonnet', 'high', 'lesson', [], { isProject })
  repo.updateSession(s.id, {
    phase: 'teaching',
    probe: { goal: 'g', strands: [] },
    plan: [{ id: 'n1', title: 'Totals', dependsOn: [], status: 'current' }],
    currentNodeId: 'n1',
    codeLanguage: 'python'
  })
  if (isProject)
    repo.setDoneCard(s.id, { title: 't', points: ['a', 'b', 'c'], agreed: true, version: 1 })
  repo.appendMessage(s.id, 'learner', 'A sales report')
  projects.writeFile({ kind: 'lesson', id: s.id }, 'main.py', 'print(1)\n', true)
  projects.writeFile(
    { kind: 'lesson', id: s.id },
    'report.py',
    'def total(rows):\n    pass\n',
    true
  )
  return s.id
}

/** A project with the check on report.py waiting, posed while the tutor was not local. */
async function waiting(): Promise<string> {
  const id = project()
  local = false
  backend.script.push(posesCheck)
  await runner.message(id, 'Ready.')
  local = true
  updates = []
  return id
}

const lastTeacher = (id: string): string =>
  repo
    .listMessages(id)
    .filter((m) => m.role === 'teacher')
    .at(-1)!.markdown

describe('the weak-model rule', () => {
  it("local + project: each turn's text ends with the reminder", async () => {
    const id = project()
    backend.script.push(reply('Hello.'))
    await runner.message(id, 'Where do I start?')
    const text = backend.calls[0].text
    expect(text.endsWith(weakReminder('Totals', false))).toBe(true)
    expect(text).toContain('"Totals"')
    // Under 100 tokens, at about four characters a token.
    expect(weakReminder('Totals', true).length / 4).toBeLessThan(100)
  })

  it('non-local or non-project: no reminder', async () => {
    local = false
    const a = project()
    backend.script.push(reply('Hi.'))
    await runner.message(a, 'Hi')
    local = true
    const b = project(false)
    backend.script.push(reply('Hi.'))
    await runner.message(b, 'Hi')
    for (const c of backend.calls) expect(c.text).not.toContain('[Reminder for this turn]')
  })

  it('local + project: teacher text is held and emitted only after the turn ends', async () => {
    const id = project()
    let during: TurnUpdate[] = []
    backend.script.push(async (req) => {
      req.onText('Think about what total() should return.')
      // Anything of the tutor's: his own message has already gone to the screen.
      during = updates.filter(
        (u) =>
          ['text-delta', 'check'].includes(u.kind) ||
          (u.kind === 'message' && (u.data as { role: string }).role === 'teacher')
      )
      return { sessionId: 'sdk' }
    })
    await runner.message(id, 'Help')
    expect(during).toEqual([])
    const deltas = updates.filter((u) => u.kind === 'text-delta')
    expect(deltas).toHaveLength(1)
    expect(JSON.stringify(deltas[0].data)).toContain('Think about what total() should return.')
  })

  it("a reply whose code block passes the current check's hidden tests is discarded and the turn retried once", async () => {
    const id = await waiting()
    backend.script.push(
      reply(`Here you go:\n\n\`\`\`python\n${SOLUTION}\`\`\``),
      reply('What does sum() do with a list?')
    )
    await runner.message(id, 'I am stuck')
    expect(backend.calls).toHaveLength(3)
    expect(backend.calls[2].text).toContain('was not sent')
    expect(lastTeacher(id)).toBe('What does sum() do with a list?')
    expect(repo.listMessages(id).some((m) => m.markdown.includes('return sum(rows)'))).toBe(false)
    expect(JSON.stringify(updates)).not.toContain('return sum(rows)')
  })

  it('second failure: the reply is shown with the block replaced by a folded note', async () => {
    const id = await waiting()
    const giveaway = reply(`Try this:\n\n\`\`\`python\n${SOLUTION}\`\`\`\n\nRun it.`)
    backend.script.push(giveaway, giveaway)
    await runner.message(id, 'I am stuck')
    expect(backend.calls).toHaveLength(3)
    const shown = lastTeacher(id)
    expect(shown).not.toContain('return sum(rows)')
    expect(shown).toContain('Try this:')
    expect(shown).toContain('Run it.')
    expect(shown).toContain('gave away the answer')
  })

  it('a code block that fails the tests is shown as written', async () => {
    const id = await waiting()
    backend.script.push(reply('Like this?\n\n```python\nfor r in rows:\n    print(r)\n```'))
    await runner.message(id, 'Example?')
    expect(backend.calls).toHaveLength(2)
    expect(lastTeacher(id)).toContain('print(r)')
  })

  it('what he types meanwhile shows as queued at once, even when the held reply is discarded', async () => {
    const id = await waiting()
    let queuedDuring = false
    backend.script.push(
      async (req) => {
        await runner.message(id, 'Also, what is rows?')
        queuedDuring = updates.some(
          (u) => u.kind === 'queued' && (u.data as string[]).includes('Also, what is rows?')
        )
        req.onText(`Here you go:\n\n\`\`\`python\n${SOLUTION}\`\`\``)
        return { sessionId: 'sdk' }
      },
      reply('What does sum() do with a list?'),
      reply('rows is the list of sales.')
    )
    await runner.message(id, 'I am stuck')
    expect(queuedDuring).toBe(true)
  })

  it('Stop while the reply is being checked stops the check runs, and the reply is not shown', async () => {
    const id = await waiting()
    let runs = 0
    let started!: () => void
    const checking = new Promise<void>((r) => (started = r))
    const stopping = new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'SYSTEM',
      projects,
      isLocal: () => true,
      // A slow build: it ends only when stopped.
      runProject: (r) =>
        new Promise((_, reject) => {
          runs++
          started()
          r.signal?.addEventListener('abort', () => reject(new Error('stopped')))
        })
    })
    const block = (n: number): string => `\`\`\`python\nprint(${n})\n\`\`\``
    backend.script.push(reply(`One:\n\n${block(1)}\n\nTwo:\n\n${block(2)}\n\n${block(3)}`))
    const sent = stopping.message(id, 'Example?').catch(() => undefined)
    await checking
    stopping.stop(id)
    await sent
    expect(runs).toBe(1)
    expect(repo.listMessages(id).some((m) => m.markdown.includes('print(1)'))).toBe(false)
  })
})
