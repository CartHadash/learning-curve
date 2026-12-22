import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import {
  ProjectRepo,
  ProjectLimitError,
  FILE_LIMIT,
  PROJECT_LIMIT,
  type Owner,
  pathClash,
  samePath
} from '../../src/main/db/project-repo'

let db: Db
let repo: ProjectRepo
let lesson: Owner
let practice: Owner

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  const sessions = new SessionsRepo(db)
  repo = new ProjectRepo(db)
  lesson = { kind: 'lesson', id: sessions.createSession('Made-up project', 'sonnet').id }
  practice = {
    kind: 'practice',
    id: sessions.createSession('Made-up practice', 'sonnet', 'high', 'practice').id
  }
})

describe('ProjectRepo', () => {
  it('refuses a path that differs from another only by case, or a file where a folder is (and back)', () => {
    repo.writeFile(lesson, 'main.py', 'print(1)\n', false)
    repo.writeFile(lesson, 'data/sales.csv', '1\n', true)
    expect(() => repo.writeFile(lesson, 'Main.py', 'x', false)).toThrow(/main\.py/)
    expect(() => repo.writeFile(lesson, 'data', 'x', false)).toThrow(/data\/sales\.csv/)
    expect(() => repo.writeFile(lesson, 'DATA', 'x', false)).toThrow()
    expect(() => repo.writeFile(lesson, 'main.py/x.py', 'x', false)).toThrow(/main\.py/)
    expect(() => repo.writeFile(lesson, 'Data/Sales.csv', 'x', true)).toThrow(/data\/sales\.csv/)
    // The same path again, or a new one beside them, is fine.
    repo.writeFile(lesson, 'main.py', 'print(2)\n', false)
    repo.writeFile(lesson, 'data/other.csv', '2\n', true)
    expect(repo.files(lesson).map((f) => f.path)).toEqual([
      'data/other.csv',
      'data/sales.csv',
      'main.py'
    ])
  })

  it('checkWrites refuses clashes among the new files and with the project', () => {
    repo.writeFile(lesson, 'main.py', 'print(1)\n', false)
    expect(() =>
      repo.checkWrites(lesson, [
        { path: 'a.py', content: '' },
        { path: 'A.py', content: '' }
      ])
    ).toThrow()
    expect(() =>
      repo.checkWrites(lesson, [
        { path: 'lib', content: '' },
        { path: 'lib/b.py', content: '' }
      ])
    ).toThrow()
    expect(() => repo.checkWrites(lesson, [{ path: 'MAIN.PY', content: '' }])).toThrow()
    expect(() => repo.checkWrites(lesson, [{ path: 'main.py', content: '' }])).not.toThrow()
  })

  it('writes files and lists them by path', () => {
    repo.writeFile(lesson, 'main.py', 'print(1)\n', false)
    repo.writeFile(lesson, 'data.csv', 'a,b\n1,2\n', true)
    expect(repo.files(lesson).map((f) => [f.path, f.given])).toEqual([
      ['data.csv', true],
      ['main.py', false]
    ])
  })

  it('writing the same path again replaces it', () => {
    repo.writeFile(lesson, 'main.py', 'one', true)
    repo.writeFile(lesson, 'main.py', 'two', true)
    expect(repo.files(lesson)).toHaveLength(1)
    expect(repo.files(lesson)[0].content).toBe('two')
  })

  it('editing a given file clears given', () => {
    repo.writeFile(lesson, 'report.py', 'def totals(): pass\n', true)
    repo.editFile(lesson, 'report.py', 'def totals(): return 3\n')
    expect(repo.files(lesson)[0]).toMatchObject({
      path: 'report.py',
      content: 'def totals(): return 3\n',
      given: false
    })
  })

  it('refuses paths that leave the project folder', () => {
    for (const bad of ['../x.py', '/etc/hosts', 'a/../../b', '', 'a\\b.py'])
      expect(() => repo.writeFile(lesson, bad, 'x', true)).toThrow()
    expect(() => repo.writeFile(lesson, 'src/util.py', 'x', true)).not.toThrow()
  })

  it('adds tests and lists them in order', () => {
    repo.addTest(lesson, {
      name: 'sums',
      input: '1 2',
      expected: '3',
      match: 'exact',
      source: 'tutor'
    })
    repo.addTest(lesson, {
      name: 'mine',
      input: '',
      expected: 'Total',
      match: 'contains',
      source: 'student'
    })
    expect(repo.tests(lesson).map((t) => [t.name, t.match, t.source])).toEqual([
      ['sums', 'exact', 'tutor'],
      ['mine', 'contains', 'student']
    ])
  })

  it('copy duplicates files and tests to a practice owner and leaves the original', () => {
    repo.writeFile(lesson, 'main.py', 'print(1)\n', false)
    repo.writeFile(lesson, 'data.csv', 'a\n', true)
    repo.addTest(lesson, { name: 't', input: '', expected: '1', match: 'exact', source: 'tutor' })
    repo.copy(lesson, practice)
    repo.editFile(practice, 'main.py', 'print(2)\n')
    expect(repo.files(practice).map((f) => [f.path, f.given])).toEqual([
      ['data.csv', true],
      ['main.py', false]
    ])
    expect(repo.tests(practice)).toHaveLength(1)
    expect(repo.files(lesson).find((f) => f.path === 'main.py')!.content).toBe('print(1)\n')
    expect(repo.tests(lesson)).toHaveLength(1)
  })

  it('remove clears one owner only', () => {
    repo.writeFile(lesson, 'main.py', 'x', false)
    repo.copy(lesson, practice)
    repo.remove(practice)
    expect(repo.files(practice)).toEqual([])
    expect(repo.files(lesson)).toHaveLength(1)
  })

  it('a deleted session takes its project files with it', () => {
    repo.writeFile(lesson, 'main.py', 'x', false)
    db.prepare('DELETE FROM sessions WHERE id = ?').run(lesson.id)
    expect(repo.files(lesson)).toEqual([])
  })

  it('size caps: a file over the file limit is refused with a clear error', () => {
    expect(() => repo.writeFile(lesson, 'big.txt', 'x'.repeat(FILE_LIMIT + 1), true)).toThrow(
      ProjectLimitError
    )
    expect(() => repo.writeFile(lesson, 'big.txt', 'x'.repeat(FILE_LIMIT + 1), true)).toThrow(
      /big\.txt/
    )
    expect(repo.files(lesson)).toEqual([])
  })

  it('size caps: a project over the project limit is refused', () => {
    const chunk = 'x'.repeat(FILE_LIMIT)
    const fit = Math.floor(PROJECT_LIMIT / FILE_LIMIT)
    for (let i = 0; i < fit; i++) repo.writeFile(lesson, `f${i}.txt`, chunk, true)
    expect(() => repo.writeFile(lesson, 'one-more.txt', 'y', true)).toThrow(ProjectLimitError)
    // Replacing a file with one of the same size still fits.
    expect(() => repo.writeFile(lesson, 'f0.txt', chunk, true)).not.toThrow()
    expect(FILE_LIMIT).toBe(64 * 1024)
    expect(PROJECT_LIMIT).toBe(512 * 1024)
  })
})

describe('names the Mac treats as one file (0.3.1)', () => {
  it('capitals and an é put together differently are the same name', () => {
    expect(samePath('Utils.py', ['utils.py'])).toBe('utils.py')
    expect(samePath('caf\u00e9.py', ['cafe\u0301.py'])).toBe('cafe\u0301.py')
    expect(pathClash('caf\u00e9.py', ['cafe\u0301.py'])).toBe('cafe\u0301.py')
    expect(samePath('util.py', ['utils.py'])).toBeNull()
  })
})
