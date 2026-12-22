/** Submitting a code project's check: the changed file, the test results, the outline (v0.3.0). */
import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { ProjectRepo, type Owner } from '../../src/main/db/project-repo'
import type { ModelBackend, TurnRequest, TurnResult } from '../../src/main/engine/model-backend'
import { TurnRunner } from '../../src/main/engine/turn-runner'
import type { ProjectRunRequest, RunResult } from '../../src/main/code/code-runner'
import { projectOutline } from '../../src/core/project/submit'

let repo: SessionsRepo
let projects: ProjectRepo
let runs: ProjectRunRequest[]
let texts: string[]
let runner: TurnRunner

class Backend implements ModelBackend {
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    texts.push(req.text)
    // Each turn poses the next check on main.py, as a project lesson would.
    await req.onToolCall('ask_check', {
      words: 'Next, finish report.py.',
      kind: 'code',
      prompt: 'Write total(rows) in report.py.',
      code: {
        language: 'python',
        file: 'report.py',
        io_tests: [{ name: 'sums the rows', input: '', expected: '6', match: 'exact' }]
      }
    })
    return { sessionId: 'sdk-1' }
  }
}

const owner = (id: string): Owner => ({ kind: 'lesson', id })

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  repo = new SessionsRepo(db)
  projects = new ProjectRepo(db)
  runs = []
  texts = []
  runner = new TurnRunner({
    repo,
    backend: new Backend(),
    emit: () => undefined,
    systemPrompt: 'SYSTEM',
    projects,
    runProject: async (r): Promise<RunResult> => {
      runs.push(r)
      return {
        output: '',
        ok: false,
        timedOut: false,
        ms: 1,
        tests: r.tests!.map((t, i) =>
          i === 0
            ? { name: t.name, ok: true }
            : { name: t.name, ok: false, message: 'Line 1: expected "0", got "".' }
        )
      }
    }
  })
})

/** A Python project being taught, with given files and a check on report.py waiting. */
async function project(): Promise<string> {
  const s = repo.createSession('A sales report', 'sonnet', 'high', 'lesson', [], {
    isProject: true
  })
  repo.updateSession(s.id, {
    phase: 'teaching',
    probe: { goal: 'g', strands: [] },
    plan: [{ id: 'n1', title: 'Totals', dependsOn: [], status: 'current' }],
    currentNodeId: 'n1',
    codeLanguage: 'python'
  })
  repo.setDoneCard(s.id, { title: 't', points: ['a', 'b', 'c'], agreed: true, version: 1 })
  repo.appendMessage(s.id, 'learner', 'A sales report')
  projects.writeFile(
    owner(s.id),
    'main.py',
    'from report import total\nprint(total([1, 2, 3]))\n',
    true
  )
  projects.writeFile(owner(s.id), 'report.py', 'def total(rows):\n    pass\n', true)
  projects.writeFile(owner(s.id), 'data.csv', 'a big file the tutor wrote\n1\n2\n3\n', true)
  await runner.message(s.id, 'Ready.')
  return s.id
}

const submit = async (id: string, code: string): Promise<string> => {
  const check = repo.pendingCheck(id)!
  await runner.answer(id, check.id, {
    code,
    language: 'python',
    run: { output: '6\n', ok: true }
  })
  return texts.at(-1)!
}

describe('submitting a project check', () => {
  it('sends the changed file, the hidden and his own test results, and the outline once', async () => {
    const id = await project()
    projects.addTest(owner(id), {
      name: 'empty list',
      input: '',
      expected: '0',
      match: 'exact',
      source: 'student'
    })
    const text = await submit(id, 'def total(rows):\n    return sum(rows)\n')
    expect(text).toContain('His file report.py (Python), as he submitted it:')
    expect(text).toContain('return sum(rows)')
    expect(text).toContain('Output when he ran the project:')
    expect(text).toContain('1 of 2 passed')
    expect(text).toContain('✓ sums the rows')
    expect(text).toContain('✗ empty list: Line 1')
    expect(text).toContain('The project now (its outline changed):')
    expect(text).toContain('- report.py: def total(rows)')
    // The tests ran on what he submitted, with the other files as saved.
    expect(runs[0].tests!.map((t) => t.name)).toEqual(['sums the rows', 'empty list'])
    expect(runs[0].files.find((f) => f.path === 'report.py')!.content).toContain('sum(rows)')
    // His file is saved as his.
    expect(projects.file(owner(id), 'report.py')).toMatchObject({ given: false })

    // The same outline is not sent again in the same conversation.
    const again = await submit(id, 'def total(rows):\n    return sum(rows)\n')
    expect(again).not.toContain('outline changed')
  })

  it('the turn text never contains unchanged files', async () => {
    const id = await project()
    const text = await submit(id, 'def total(rows):\n    return sum(rows)\n')
    expect(text).not.toContain('a big file the tutor wrote')
    expect(text).not.toContain('print(total([1, 2, 3]))')
    // A given file submitted as it was is named, not sent.
    const same = await submit(id, 'def total(rows):\n    return sum(rows)\n')
    expect(same).toContain('return sum(rows)')
    const id2 = await project()
    const untouched = await submit(id2, 'def total(rows):\n    pass\n')
    expect(untouched).toContain('report.py (Python) is unchanged')
    expect(untouched).not.toContain('    pass')
  })

  it('a test run that fails to start still sends his answer, with a line saying the tests could not run', async () => {
    const id = await project()
    const broken = new TurnRunner({
      repo,
      backend: new Backend(),
      emit: () => undefined,
      systemPrompt: 'SYSTEM',
      projects,
      runProject: async () => {
        throw new Error('EEXIST: file already exists, mkdir')
      }
    })
    const check = repo.pendingCheck(id)!
    await broken.answer(id, check.id, {
      code: 'def total(rows):\n    return sum(rows)\n',
      language: 'python',
      run: { output: '6\n', ok: true }
    })
    const text = texts.at(-1)!
    expect(text).toContain('return sum(rows)')
    expect(text).toContain('The tests could not be run')
    expect(repo.getTurnState(id).status).toBe('idle')
  })

  it('a check that is not a project file keeps the plain code answer', async () => {
    const s = repo.createSession('Loops', 'sonnet', 'high', 'lesson', [])
    repo.updateSession(s.id, {
      phase: 'teaching',
      probe: { goal: 'g', strands: [] },
      plan: [{ id: 'n1', title: 'Loops', dependsOn: [], status: 'current' }],
      currentNodeId: 'n1'
    })
    repo.appendMessage(s.id, 'learner', 'Loops')
    const check = repo.addCheck({
      sessionId: s.id,
      messageSeq: 1,
      kind: 'code',
      prompt: 'Print 1 to 3.',
      code: { language: 'python' }
    })
    repo.setTurnState({ sessionId: s.id, status: 'idle', pendingCheckId: check.id })
    await runner.answer(s.id, check.id, {
      code: 'for i in range(3): print(i + 1)',
      language: 'python'
    })
    expect(texts.at(-1)).toContain('His code (Python):')
    expect(runs).toHaveLength(0)
  })

  it('outlines name each file and its main parts', () => {
    const outline = projectOutline(
      [
        {
          path: 'main.py',
          content: 'import x\n\ndef main():\n    pass\n\nclass Shop:\n  def add(self, n):\n',
          given: true,
          updatedAt: ''
        },
        { path: 'data.csv', content: '1\n2\n', given: true, updatedAt: '' }
      ],
      'python'
    )
    expect(outline).toBe(
      '- main.py (given): def main(); class Shop; def add(self, n)\n- data.csv (given): 3 lines'
    )
  })
})

describe('tests that take long (0.3.1)', () => {
  it('Stop ends them, words typed meanwhile wait, and the answer still reaches the tutor', async () => {
    const id = await project()
    const states: string[] = []
    let began!: () => void
    const started = new Promise<void>((r) => (began = r))
    const slow = new TurnRunner({
      repo,
      backend: new Backend(),
      emit: (u) => {
        if (u.kind === 'state') states.push((u.data as { status: string }).status)
      },
      systemPrompt: 'SYSTEM',
      projects,
      runProject: (r) =>
        new Promise((done) => {
          r.signal!.addEventListener('abort', () =>
            done({
              output: '',
              ok: false,
              timedOut: false,
              ms: 1,
              tests: r.tests!.map((t) => ({ name: t.name, ok: false, message: 'Not finished' }))
            })
          )
          began()
        })
    })
    const n = texts.length
    const answer = slow.answer(id, repo.pendingCheck(id)!.id, {
      code: 'while True: pass',
      language: 'python'
    })
    await started
    expect(slow.isRunning(id)).toBe(true)
    expect(states).toEqual(['running'])
    await slow.message(id, 'It hangs')
    slow.stop(id)
    await answer
    expect(texts[n]).toContain('while True: pass')
    expect(texts[n]).toContain('Not finished')
    expect(texts[n + 1]).toContain('It hangs')
    expect(slow.isRunning(id)).toBe(false)
  })

  it('a check on Report.py works on the report.py he has', async () => {
    const id = await project()
    const text = await submit(id, 'def total(rows):\n    return 6\n')
    expect(text).toContain('report.py')
    class Capital extends Backend {
      async runTurn(req: TurnRequest): Promise<TurnResult> {
        await req.onToolCall('ask_check', {
          words: 'Again.',
          kind: 'code',
          prompt: 'Fix it.',
          code: { language: 'python', file: 'Report.py' }
        })
        return { sessionId: 'sdk-2' }
      }
    }
    await new TurnRunner({
      repo,
      backend: new Capital(),
      emit: () => undefined,
      systemPrompt: 'SYSTEM',
      projects
    }).message(id, 'Go on.')
    expect(repo.pendingCheck(id)!.code!.file).toBe('report.py')
  })
})
