/** A code project's files: the tutor's given files, his edits, and the panel's channels (12-16). */
import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { ProjectRepo, type Owner } from '../../src/main/db/project-repo'
import type { ModelBackend, TurnRequest, TurnResult } from '../../src/main/engine/model-backend'
import { TurnRunner } from '../../src/main/engine/turn-runner'
import { lessonTools } from '../../src/core/engine/phase-tools'
import { validateToolCall } from '../../src/core/engine/validate-tools'
import { projectHandlers, type ProjectHandlers } from '../../src/main/code/project-ipc'
import type { ProjectRunRequest, RunResult } from '../../src/main/code/code-runner'
import type { TurnUpdate } from '../../src/shared/ipc'

type Step = (req: TurnRequest) => Promise<TurnResult>

class FakeBackend implements ModelBackend {
  calls: TurnRequest[] = []
  constructor(private script: Step[]) {}
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    this.calls.push(req)
    const step = this.script.shift()
    if (!step) throw new Error('FakeBackend: no scripted step left')
    return step(req)
  }
}

let repo: SessionsRepo
let projects: ProjectRepo
let updates: TurnUpdate[]

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  repo = new SessionsRepo(db)
  projects = new ProjectRepo(db)
  updates = []
})

/** A Python project being taught, its card agreed. */
function project(language: string | null = 'python'): string {
  const s = repo.createSession('A sales report', 'sonnet', 'high', 'lesson', [], {
    isProject: true
  })
  repo.updateSession(s.id, {
    phase: 'teaching',
    probe: { goal: 'g', strands: [] },
    plan: [{ id: 'n1', title: 'Read the data', dependsOn: [], status: 'current' }],
    currentNodeId: 'n1',
    ...(language ? { codeLanguage: language } : {})
  })
  repo.setDoneCard(s.id, { title: 't', points: ['a', 'b', 'c'], agreed: true, version: 1 })
  repo.appendMessage(s.id, 'learner', 'A sales report')
  return s.id
}

async function turn(
  id: string,
  calls: Array<[string, object]>,
  fail = false
): Promise<Array<{ text: string; isError?: boolean }>> {
  const results: Array<{ text: string; isError?: boolean }> = []
  const backend = new FakeBackend([
    async (req) => {
      req.onText('Here are the files.')
      for (const [name, args] of calls) results.push(await req.onToolCall(name, args))
      if (fail) throw new Error('network down')
      return { sessionId: 'sdk' }
    }
  ])
  const runner = new TurnRunner({
    repo,
    backend,
    emit: (u) => updates.push(u),
    systemPrompt: 'SYSTEM',
    projects
  })
  await runner.message(id, 'Go on.')
  return results
}

const owner = (id: string): Owner => ({ kind: 'lesson', id })

describe('project_files', () => {
  it('writes given files once the turn is saved, and tells the window', async () => {
    const id = project()
    const [r] = await turn(id, [
      ['project_files', { files: [{ path: 'data.csv', content: '1\n2\n' }] }]
    ])
    expect(r.isError).toBeFalsy()
    expect(projects.files(owner(id))).toMatchObject([
      { path: 'data.csv', content: '1\n2\n', given: true }
    ])
    expect(updates.some((u) => u.kind === 'project-files')).toBe(true)
  })

  it('a turn that fails writes nothing', async () => {
    const id = project()
    await turn(id, [['project_files', { files: [{ path: 'data.csv', content: 'x' }] }]], true)
    expect(projects.files(owner(id))).toEqual([])
  })

  it('a student file is never overwritten: the error names the file', async () => {
    const id = project()
    projects.writeFile(owner(id), 'report.py', 'def total(): pass', true)
    projects.editFile(owner(id), 'report.py', 'def total(rows): return 1')
    const [r] = await turn(id, [
      [
        'project_files',
        {
          files: [
            { path: 'report.py', content: 'def total(rows): return sum(rows)' },
            { path: 'data.csv', content: '1' }
          ]
        }
      ]
    ])
    expect(r.isError).toBe(true)
    expect(r.text).toContain('report.py')
    expect(projects.file(owner(id), 'report.py')!.content).toBe('def total(rows): return 1')
    expect(projects.file(owner(id), 'data.csv')).toBeNull()
  })

  it('a given file the learner has not touched can be replaced', async () => {
    const id = project()
    projects.writeFile(owner(id), 'data.csv', 'old', true)
    const [r] = await turn(id, [
      ['project_files', { files: [{ path: 'data.csv', content: 'new' }] }]
    ])
    expect(r.isError).toBeFalsy()
    expect(projects.file(owner(id), 'data.csv')).toMatchObject({ content: 'new', given: true })
  })

  it("an edit he makes while the turn runs wins over the tutor's file, and a clash then is skipped", async () => {
    const id = project()
    projects.writeFile(owner(id), 'data.csv', 'old', true)
    const results: Array<{ text: string; isError?: boolean }> = []
    const backend = new FakeBackend([
      async (req) => {
        results.push(
          await req.onToolCall('project_files', {
            files: [
              { path: 'data.csv', content: 'tutor' },
              { path: 'Notes.md', content: 'tutor notes' }
            ]
          })
        )
        // Meanwhile, in the panel: he edits data.csv and adds his own notes.md.
        projects.editFile(owner(id), 'data.csv', 'mine')
        projects.writeFile(owner(id), 'notes.md', 'my notes', false)
        req.onText('Here are the files.')
        return { sessionId: 'sdk' }
      }
    ])
    const runner = new TurnRunner({
      repo,
      backend,
      emit: (u) => updates.push(u),
      systemPrompt: 'SYSTEM',
      projects
    })
    await runner.message(id, 'Go on.')
    expect(results[0].isError).toBeFalsy()
    expect(projects.file(owner(id), 'data.csv')).toMatchObject({ content: 'mine', given: false })
    expect(projects.file(owner(id), 'notes.md')).toMatchObject({ content: 'my notes' })
    expect(repo.getTurnState(id).status).toBe('idle')
  })

  it('a path outside the project is refused', () => {
    const ctx = {
      phase: 'teaching' as const,
      pendingCheckId: null,
      hasProbe: true,
      planIds: ['n1'],
      project: { cardAgreed: true, code: true, language: 'python' }
    }
    for (const path of ['../x.py', '/etc/x', 'a//b', 'a\\b'])
      expect(validateToolCall('project_files', { files: [{ path, content: '' }] }, ctx).ok).toBe(
        false
      )
    expect(
      validateToolCall('project_files', { files: [{ path: 'data/a.csv', content: '' }] }, ctx).ok
    ).toBe(true)
    // Not a code project: refused.
    expect(
      validateToolCall(
        'project_files',
        { files: [{ path: 'a.csv', content: '' }] },
        { ...ctx, project: { cardAgreed: true } }
      ).ok
    ).toBe(false)
  })

  it('is offered to code projects and to projects whose language is not settled yet', () => {
    const o = { holdPlan: false, styleWanted: false }
    expect(lessonTools('teaching', { ...o, project: true, codeProject: true })).toContain(
      'project_files'
    )
    expect(lessonTools('teaching', { ...o, project: true })).not.toContain('project_files')
    expect(lessonTools('teaching', { ...o, codeProject: true })).not.toContain('project_files')
    expect(lessonTools('probing', { ...o, project: true, codeProject: true })).not.toContain(
      'project_files'
    )
  })

  it('a check opens a project file and carries hidden io tests, only in code projects', () => {
    const ctx = {
      phase: 'teaching' as const,
      pendingCheckId: null,
      hasProbe: true,
      planIds: ['n1'],
      project: { cardAgreed: true, code: true, language: 'python' }
    }
    const check = {
      words: 'Now write totals().',
      kind: 'code',
      prompt: 'Write totals() in report.py.',
      code: {
        language: 'python',
        file: 'report.py',
        io_tests: [{ name: 'sums', input: '', expected: '6', match: 'exact' }]
      }
    }
    expect(validateToolCall('ask_check', check, ctx).ok).toBe(true)
    expect(validateToolCall('ask_check', check, { ...ctx, project: undefined }).ok).toBe(false)
    expect(
      validateToolCall(
        'ask_check',
        { ...check, code: { ...check.code, language: 'rust', file: 'main.rs' } },
        ctx
      ).ok
    ).toBe(false)
  })

  it('set_plan saves the scope of a project', async () => {
    const id = project()
    const scope = {
      needed: [{ name: 'lists', why: 'rows of sales' }],
      later: [{ name: 'classes' }],
      skip: [{ name: 'async' }]
    }
    const [r] = await turn(id, [
      ['set_plan', { nodes: [{ id: 'n1', title: 'Read', dependsOn: [] }], scope }]
    ])
    expect(r.isError).toBeFalsy()
    expect(repo.getSession(id)!.scope).toEqual(scope)
    expect(updates.find((u) => u.kind === 'project')!.data).toMatchObject({ scope })
  })
})

describe('the project panel channels', () => {
  function handlers(run?: (r: ProjectRunRequest) => Promise<RunResult>): {
    h: ProjectHandlers
    seen: ProjectRunRequest[]
  } {
    const seen: ProjectRunRequest[] = []
    const h = projectHandlers({
      projects,
      sessions: repo,
      runner: {
        runProject: async (r) => {
          seen.push(r)
          return run ? run(r) : { output: 'ok\n', ok: true, timedOut: false, ms: 1 }
        }
      },
      hiddenTests: () => [{ name: 'hidden', input: '', expected: '6', match: 'exact' }]
    })
    return { h, seen }
  }

  it('saving a file he changed makes it his; saving it unchanged keeps it given', () => {
    const id = project()
    const { h } = handlers()
    projects.writeFile(owner(id), 'main.py', 'print(1)', true)
    expect(h.saveFile({ sessionId: id, path: 'main.py', content: 'print(1)' }).given).toBe(true)
    expect(h.saveFile({ sessionId: id, path: 'main.py', content: 'print(2)' }).given).toBe(false)
  })

  it('run uses the open editor in place of the saved file', async () => {
    const id = project()
    const { h, seen } = handlers()
    projects.writeFile(owner(id), 'main.py', 'print(1)', true)
    projects.writeFile(owner(id), 'data.csv', '1', true)
    await h.run({
      sessionId: id,
      language: 'python',
      open: { path: 'main.py', content: 'print(2)' }
    })
    expect(seen[0].files).toEqual([
      { path: 'data.csv', content: '1' },
      { path: 'main.py', content: 'print(2)' }
    ])
    expect(seen[0].tests).toBeUndefined()
  })

  it('Run tests runs his own tests and the hidden ones', async () => {
    const id = project()
    const { h, seen } = handlers()
    h.addTest({ sessionId: id, test: { name: 'empty file', input: '', expected: '0' } })
    await h.run({ sessionId: id, language: 'python', tests: true })
    expect(seen[0].tests!.map((t) => t.name)).toEqual(['empty file', 'hidden'])
    expect(projects.tests(owner(id))[0]).toMatchObject({ source: 'student', match: 'exact' })
  })

  it('hidden tests stay hidden: he sees only their name and whether they passed', async () => {
    const id = project()
    projects.addTest(owner(id), {
      name: 'tutor kept',
      input: 'secret in',
      expected: 'secret out',
      match: 'exact',
      source: 'tutor'
    })
    const { h } = handlers(async (r) => ({
      output: '',
      ok: false,
      timedOut: false,
      ms: 1,
      tests: r.tests!.map((t) => ({
        name: t.name,
        ok: false,
        message: `Line 1: expected "${t.expected}", got "".`
      }))
    }))
    h.addTest({ sessionId: id, test: { name: 'mine', input: '', expected: '0' } })
    const r = await h.run({ sessionId: id, language: 'python', tests: true })
    expect(r.tests).toEqual([
      { name: 'tutor kept', ok: false },
      { name: 'mine', ok: false, message: 'Line 1: expected "0", got "".' },
      { name: 'hidden', ok: false }
    ])
    expect(JSON.stringify(r)).not.toContain('secret')
    expect(JSON.stringify(r)).not.toContain('"6"')
    // The panel's list never carries a tutor test's input or expected output either.
    expect(JSON.stringify(h.files({ sessionId: id }))).not.toContain('secret')
  })

  it('refuses a lesson that is not a project, and SQL', async () => {
    const plain = repo.createSession('x', 'sonnet', 'high', 'lesson', []).id
    const id = project()
    const { h } = handlers()
    expect(() => h.files({ sessionId: plain })).toThrow()
    await expect(h.run({ sessionId: id, language: 'sql' })).rejects.toThrow()
  })

  it('Stop aborts the run in progress', async () => {
    const id = project()
    let signal: AbortSignal | undefined
    const { h } = handlers(
      (r) =>
        new Promise((ok) => {
          signal = r.signal
          r.signal!.addEventListener('abort', () =>
            ok({ output: '', ok: false, timedOut: false, ms: 0 })
          )
        })
    )
    const running = h.run({ sessionId: id, language: 'python' })
    await Promise.resolve()
    h.stop({ sessionId: id })
    await running
    expect(signal!.aborted).toBe(true)
  })
})
