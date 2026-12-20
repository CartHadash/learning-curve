/** Practice on a copy of a finished code project (12-16 design, "Practice"; v0.3.0). */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = vi.hoisted(() => new Map<string, (e: unknown, p: unknown) => unknown>())
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (e: unknown, p: unknown) => unknown) => handlers.set(channel, fn)
  },
  dialog: {},
  shell: {},
  BrowserWindow: { getAllWindows: () => [], fromWebContents: () => null },
  app: { getPath: () => '/tmp' }
}))

import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { PracticeRepo } from '../../src/main/db/practice-repo'
import { ReviewsRepo } from '../../src/main/db/reviews-repo'
import { ProjectRepo, type Owner } from '../../src/main/db/project-repo'
import { PracticeTools } from '../../src/main/engine/practice-tools'
import { TurnRunner } from '../../src/main/engine/turn-runner'
import type { ModelBackend, TurnRequest } from '../../src/main/engine/model-backend'
import { registerIpcHandlers } from '../../src/main/lesson/lesson-ipc'
import { practiceProject } from '../../src/core/project/project'
import { guessLanguage } from '../../src/core/code/languages'
import type { Session } from '../../src/core/types'

type Step = (req: TurnRequest) => Promise<{ sessionId: string }>
class FakeBackend implements ModelBackend {
  calls: TurnRequest[] = []
  constructor(private script: Step[]) {}
  async runTurn(req: TurnRequest): Promise<{ sessionId: string }> {
    this.calls.push(req)
    const step = this.script.shift()
    if (!step) throw new Error('FakeBackend: no scripted step left')
    return step(req)
  }
}

const ORIGINAL = 'def total(rows):\n    return sum(rows)\n'
const BUGGY = 'def total(rows):\n    return sum(rows[1:])\n'

let db: Db
let sessions: SessionsRepo
let practice: PracticeRepo
let projects: ProjectRepo
let lessonId: string

const lesson: (id: string) => Owner = (id) => ({ kind: 'lesson', id })
const copyOf: (id: string) => Owner = (id) => ({ kind: 'practice', id })

beforeEach(() => {
  handlers.clear()
  db = openDatabase(':memory:')
  migrate(db)
  sessions = new SessionsRepo(db)
  practice = new PracticeRepo(db)
  projects = new ProjectRepo(db)
  for (const id of [1, 2])
    db.prepare(
      'INSERT INTO propositions (id, text, norm, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(id, `Idea ${id}`, `idea ${id}`, '2026-11-01T12:00:00Z', '2026-11-01T12:00:00Z')
  // A finished Python project lesson.
  lessonId = sessions.createSession('A sales report in Python', 'sonnet', 'high', 'lesson', [], {
    isProject: true
  }).id
  sessions.updateSession(lessonId, { phase: 'done', codeLanguage: 'python' })
  projects.writeFile(
    lesson(lessonId),
    'main.py',
    'from report import total\nprint(total([1, 2, 3]))\n',
    true
  )
  projects.writeFile(lesson(lessonId), 'report.py', ORIGINAL, false)
  registerIpcHandlers(
    sessions,
    ...([{}, {}, {}, {}, {}, '/uploads'] as unknown as [never, never, never, never, never, never]),
    undefined,
    practice,
    undefined,
    undefined,
    undefined,
    undefined,
    null,
    undefined,
    projects
  )
})

const create = (p: unknown): Promise<Session> =>
  handlers.get('sessions:create')!(null, p) as Promise<Session>

const runner = (backend: ModelBackend): TurnRunner =>
  new TurnRunner({
    repo: sessions,
    backend,
    emit: () => undefined,
    systemPrompt: 'LESSON',
    projects,
    runProject: async (r) => ({
      output: '6\n',
      ok: true,
      timedOut: false,
      ms: 1,
      tests: r.tests!.map((t) => ({ name: t.name, ok: true }))
    }),
    practice: new PracticeTools({
      practice,
      sessions,
      emit: () => undefined,
      ideas: (ids) => ids.map((id) => ({ id, text: `Idea ${id}` })),
      systemPrompt: 'PRACTICE',
      reviews: new ReviewsRepo(db),
      today: () => '2026-12-20'
    })
  })

const plantBug: Step = async (req) => {
  const r = await req.onToolCall('pose_problem', {
    mode: 'recall',
    kind: 'code',
    prompt: 'Someone broke total() in report.py. Find and fix it.',
    code: {
      language: 'python',
      file: 'report.py',
      starter: BUGGY,
      io_tests: [{ name: 'sums all rows', input: '', expected: '6', match: 'exact' }]
    },
    modelSolution: 'rows[1:] skips the first row.',
    targetIds: [1]
  })
  expect(r.isError).toBeFalsy()
  return { sessionId: 'sdk' }
}

describe('practice on a project copy', () => {
  it('original files unchanged after practice edits', async () => {
    const p = await create({ goal: 'Python sales report', kind: 'practice' })
    expect(p.codeLanguage).toBe('python')
    expect(projects.files(copyOf(p.id)).map((f) => f.path)).toEqual(['main.py', 'report.py'])

    const backend = new FakeBackend([plantBug, async () => ({ sessionId: 'sdk' })])
    const r = runner(backend)
    await r.start(p.id)
    expect(backend.calls[0].text).toContain('copy of his own finished python project')
    expect(backend.calls[0].text).toContain('- report.py: def total(rows)')
    // The planted bug lands in the copy only.
    expect(projects.file(copyOf(p.id), 'report.py')!.content).toBe(BUGGY)

    const problem = practice.openProblem(p.id)!
    await r.answerProblem(p.id, problem.id, { code: ORIGINAL + '# fixed\n', language: 'python' })
    expect(backend.calls[1].text).toContain('His file report.py')
    expect(backend.calls[1].text).toContain('1 of 1 passed')
    expect(projects.file(copyOf(p.id), 'report.py')!.content).toContain('# fixed')

    // The finished project is as he left it.
    expect(projects.file(lesson(lessonId), 'report.py')!.content).toBe(ORIGINAL)
    expect(projects.files(lesson(lessonId))).toHaveLength(2)
  })

  it("practice without a project gets today's problems", async () => {
    const p = await create({ goal: 'Planes and normals', kind: 'practice' })
    expect(projects.files(copyOf(p.id))).toEqual([])
    expect(p.codeLanguage ?? null).toBeNull()
    const backend = new FakeBackend([async () => ({ sessionId: 'sdk' })])
    await runner(backend).start(p.id)
    expect(backend.calls[0].text).not.toContain('finished')
    expect(backend.calls[0].text).toContain('Begin with a warm-up recall problem.')
  })

  it('picks the project the ideas came from, else one in the language the goal names', () => {
    const all = sessions.listSessions()
    expect(
      practiceProject({ goal: 'Vectors', fromLessons: new Set([lessonId]) }, all, guessLanguage)?.id
    ).toBe(lessonId)
    expect(
      practiceProject({ goal: 'More Python', fromLessons: new Set() }, all, guessLanguage)?.id
    ).toBe(lessonId)
    expect(
      practiceProject({ goal: 'Rust loops', fromLessons: new Set() }, all, guessLanguage)
    ).toBeNull()
    // An unfinished project is not practised on.
    sessions.updateSession(lessonId, { phase: 'teaching' })
    expect(
      practiceProject(
        { goal: 'More Python', fromLessons: new Set() },
        sessions.listSessions(),
        guessLanguage
      )
    ).toBeNull()
  })
})
