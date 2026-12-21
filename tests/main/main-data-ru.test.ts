/**
 * The data group's words in Russian (Russian version design 2026-12-03, §3): for each folder, one
 * message he sees (a repo's "no longer exists", a subjects form error, a library indexing error,
 * the code runner's notes and the Claude-leftovers notice) comes out in the chosen language.
 */
import { existsSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeI18n } from '../../src/shared/i18n'
import { setMainI18n } from '../../src/main/language/i18n'

const handlers = vi.hoisted(() => new Map<string, (e: unknown, p: unknown) => unknown>())
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (e: unknown, p: unknown) => unknown) => handlers.set(channel, fn)
  },
  dialog: {}
}))

import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { DeadlinesRepo } from '../../src/main/db/deadlines-repo'
import { SubjectsRepo } from '../../src/main/db/subjects-repo'
import { LibraryRepo } from '../../src/main/db/library-repo'
import { CATALOG } from '../../src/core/subjects/catalog'
import { registerSubjectsHandlers } from '../../src/main/subjects/subjects-ipc'
import { LibraryIndexer, type IndexerDeps } from '../../src/main/library/indexer'
import { LibraryService } from '../../src/main/library/library-service'
import { CodeRunner } from '../../src/main/code/code-runner'
import { registerCodeHandlers } from '../../src/main/code/code-ipc'
import { registerClaudeHandlers } from '../../src/main/processes/claude-ipc'
import type { ProcessRegistry } from '../../src/main/processes/process-registry'

afterEach(() => setMainI18n(makeI18n('en')))

const db = (): ReturnType<typeof openDatabase> => {
  const d = openDatabase(':memory:')
  migrate(d)
  return d
}

describe('the data group in Russian: db', () => {
  it('a deadline that is gone is reported in Russian', () => {
    const repo = new DeadlinesRepo(db())
    setMainI18n(makeI18n('ru'))
    expect(() => repo.update(999, { title: 'x', due: '2026-12-10', subjectId: null })).toThrow(
      'Этого срока больше нет.'
    )
  })

  it('a topic in use names where, counted the Russian way', () => {
    const d = db()
    const repo = new SubjectsRepo(d)
    repo.seed(CATALOG)
    const now = new Date().toISOString()
    for (const id of ['s1', 's2'])
      d.prepare(
        `INSERT INTO sessions (id, title, goal, phase, model, created_at, updated_at)
         VALUES (?, 'Planes', 'planes', 'teaching', 'sonnet', ?, ?)`
      ).run(id, now, now)
    d.prepare(
      `INSERT INTO session_topics (session_id, subject_id, topic_id, confirmed, by)
       VALUES ('s1', 'math-aa-hl', 'g_line', 1, 'him'), ('s2', 'math-aa-hl', 'g_line', 1, 'him')`
    ).run()
    setMainI18n(makeI18n('ru'))
    expect(repo.removeTopic('g_line')).toEqual({ ok: false, usedIn: ['2 урока'] })
  })
})

describe('the data group in Russian: subjects', () => {
  it('a form error from the Subjects screen is Russian', () => {
    const d = db()
    registerSubjectsHandlers({
      subjects: new SubjectsRepo(d),
      marks: {} as never
    })
    setMainI18n(makeI18n('ru'))
    expect(() => handlers.get('marks:delete-result')!(null, {})).toThrow('Выберите работу.')
    expect(() => handlers.get('tags:get')!(null, {})).toThrow('Не указан урок.')
  })
})

describe('the data group in Russian: library', () => {
  it('a file that could not be read is recorded in Russian', async () => {
    const repo = new LibraryRepo(db())
    repo.setFolders(['/lib'])
    const deps: IndexerDeps = {
      repo,
      pdf: {
        info: async () => {
          throw new Error('boom')
        },
        pages: async () => [],
        ocr: async () => []
      },
      scan: async () => ({ files: [{ path: '/lib/a.pdf', size: 1, mtimeMs: 1 }], unreadable: [] }),
      power: { paused: () => null },
      emit: () => undefined,
      rest: async () => undefined
    } as unknown as IndexerDeps
    setMainI18n(makeI18n('ru'))
    await new LibraryIndexer(deps).runOnce()
    expect(repo.listFiles()[0]).toMatchObject({
      status: 'error',
      error: 'Этот файл не удалось прочитать.'
    })
  })

  it('adding a folder already in the library is refused in Russian', () => {
    const repo = new LibraryRepo(db())
    repo.setFolders(['/lib'])
    const service = new LibraryService(repo, { start: () => undefined } as never)
    setMainI18n(makeI18n('ru'))
    expect(() => service.addFolder('/lib/maths')).toThrow('Эта папка уже входит в Вашу библиотеку.')
  })
})

describe('the data group in Russian: code', () => {
  it('the Run button refuses in Russian, and the runner says what it cannot run', async () => {
    registerCodeHandlers({ runner: new CodeRunner({ python: () => '/usr/bin/python3' }) })
    setMainI18n(makeI18n('ru'))
    expect(() => handlers.get('code:run')!(null, null)).toThrow('Нечего запускать.')
    const r = await new CodeRunner({ python: () => '/usr/bin/python3' }).run({
      language: 'kotlin',
      code: 'fun main() {}'
    })
    expect(r.output).toBe('Learning Curve пока не умеет запускать kotlin.')
  })

  const real = existsSync('/usr/bin/python3') ? it : it.skip
  real('code that never ends is stopped with a Russian note', async () => {
    setMainI18n(makeI18n('ru'))
    const quick = new CodeRunner({ python: () => '/usr/bin/python3', timeoutMs: 2000 })
    const r = await quick.run({ language: 'python', code: 'while True:\n    pass' })
    expect(r.timedOut).toBe(true)
    expect(r.output).toContain('… (остановлено через 2 секунды)')
  })

  real('a test not run because his code failed says so in Russian', async () => {
    setMainI18n(makeI18n('ru'))
    const r = await new CodeRunner({ python: () => '/usr/bin/python3', timeoutMs: 3000 }).run({
      language: 'python',
      code: 'print(undefined_name)',
      tests: [{ name: 't', code: 'assert True' }]
    })
    expect(r.tests).toEqual([
      { name: 't', ok: false, message: 'Не запущен: Ваш код сначала остановился с ошибкой.' }
    ])
  })
})

describe('the data group in Russian: processes', () => {
  it('the Claude-leftovers notice is Russian', async () => {
    registerClaudeHandlers({
      registry: { list: () => [] } as unknown as ProcessRegistry,
      stopLesson: () => undefined,
      notice: () => true,
      swept: Promise.resolve([
        { kind: 'paper-write', label: 'составление работы' },
        { kind: 'paper-mark', label: 'проверка работы' }
      ])
    })
    setMainI18n(makeI18n('ru'))
    expect(await handlers.get('claude:leftovers')!(null, undefined)).toBe(
      'С прошлого раза Claude ещё работал (составление работы и проверка работы). Теперь он остановлен.'
    )
  })
})
