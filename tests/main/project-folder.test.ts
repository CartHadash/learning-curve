/** Save as folder: a finished code project written where he picks, with a README (12-16). */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SessionsRepo } from '../../src/main/db/sessions-repo'
import { ProjectRepo } from '../../src/main/db/project-repo'
import { projectHandlers } from '../../src/main/code/project-ipc'
import { folderIsEmpty, projectReadme } from '../../src/main/code/project-folder'

let repo: SessionsRepo
let projects: ProjectRepo
let root: string
let picked: string | null

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  repo = new SessionsRepo(db)
  projects = new ProjectRepo(db)
  root = mkdtempSync(join(tmpdir(), 'lc-save-'))
  picked = null
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function project(language = 'python'): string {
  const s = repo.createSession('A sales report', 'sonnet', 'high', 'lesson', [], {
    isProject: true
  })
  repo.updateSession(s.id, { codeLanguage: language })
  projects.writeFile({ kind: 'lesson', id: s.id }, 'main.py', 'print("hi")\n', false)
  projects.writeFile({ kind: 'lesson', id: s.id }, 'data/sales.csv', '1\n', true)
  return s.id
}

const handlers = (): ReturnType<typeof projectHandlers> =>
  projectHandlers({
    projects,
    sessions: repo,
    runner: { runProject: async () => ({ output: '', ok: true, timedOut: false, ms: 0 }) },
    pickFolder: async () => picked
  })

describe('Save as folder', () => {
  it('writes all files and the README', async () => {
    const id = project()
    picked = join(root, 'report')
    const r = await handlers().saveFolder({ sessionId: id })
    expect(r).toEqual({ status: 'saved', folder: picked })
    expect(readFileSync(join(picked, 'main.py'), 'utf8')).toBe('print("hi")\n')
    expect(readFileSync(join(picked, 'data', 'sales.csv'), 'utf8')).toBe('1\n')
    const readme = readFileSync(join(picked, 'README.md'), 'utf8')
    expect(readme).toContain('python3 main.py')
    expect(readme).toContain('Python')
  })

  it('refuses a non-empty folder unless the learner confirms', async () => {
    const id = project()
    picked = root
    writeFileSync(join(root, 'notes.txt'), 'mine')
    const h = handlers()
    expect(await h.saveFolder({ sessionId: id })).toEqual({ status: 'not-empty', folder: root })
    expect(existsSync(join(root, 'main.py'))).toBe(false)
    expect(await h.saveFolder({ sessionId: id, again: true })).toEqual({
      status: 'saved',
      folder: root
    })
    expect(existsSync(join(root, 'main.py'))).toBe(true)
    expect(readFileSync(join(root, 'notes.txt'), 'utf8')).toBe('mine')
  })

  it('a yes counts only for the folder just refused', async () => {
    const id = project()
    expect(await handlers().saveFolder({ sessionId: id, again: true })).toEqual({
      status: 'cancelled'
    })
  })

  it('cancelling the picker writes nothing', async () => {
    const id = project()
    expect(await handlers().saveFolder({ sessionId: id })).toEqual({ status: 'cancelled' })
  })

  it('a project file named README.md keeps its name', async () => {
    const id = project()
    projects.writeFile({ kind: 'lesson', id }, 'README.md', '# Mine\n', false)
    picked = join(root, 'x')
    await handlers().saveFolder({ sessionId: id })
    expect(readFileSync(join(picked, 'README.md'), 'utf8')).toBe('# Mine\n')
    expect(readFileSync(join(picked, 'HOW-TO-RUN.md'), 'utf8')).toContain('python3 main.py')
  })

  it('a project file named readme.md in any case keeps its name too', async () => {
    const id = project()
    projects.writeFile({ kind: 'lesson', id }, 'readme.md', '# Mine\n', false)
    picked = join(root, 'y')
    await handlers().saveFolder({ sessionId: id })
    expect(readdirSync(picked)).not.toContain('README.md')
    expect(readFileSync(join(picked, 'readme.md'), 'utf8')).toBe('# Mine\n')
    expect(readFileSync(join(picked, 'HOW-TO-RUN.md'), 'utf8')).toContain('python3 main.py')
  })

  it('each language says how to run it with its real tools', () => {
    expect(projectReadme('rust', 'T')).toContain('rustc main.rs -o program')
    expect(projectReadme('java', 'T')).toContain('java -cp classes Main')
    expect(projectReadme('csharp', 'T')).toContain('dotnet run')
    expect(folderIsEmpty(join(root, 'none'))).toBe(true)
    writeFileSync(join(root, '.DS_Store'), '')
    expect(folderIsEmpty(root)).toBe(true)
  })
})

describe('Save as folder: the awkward cases (0.3.1)', () => {
  it('names each source once some are in folders, quoted for the shell', () => {
    const c = projectReadme('c', 'T', ['main.c', 'src/my util.c', 'src/util.h'])
    expect(c).toContain("cc -std=c17 -Wall -I. main.c './src/my util.c' -o program -lm")
    expect(projectReadme('java', 'T', ['Main.java', 'shop/Cart.java'])).toContain(
      'javac -d classes Main.java shop/Cart.java'
    )
    expect(projectReadme('c', 'T', ['main.c', 'util.c'])).toContain('*.c -o program')
  })

  it("never writes over a learner's own README or HOW-TO-RUN", async () => {
    const id = project()
    const owner = { kind: 'lesson', id } as const
    projects.writeFile(owner, 'readme.md', 'mine', false)
    projects.writeFile(owner, 'HOW-TO-RUN.md', 'mine too', false)
    picked = join(root, 'report')
    await handlers().saveFolder({ sessionId: id })
    expect(readFileSync(join(picked, 'readme.md'), 'utf8')).toBe('mine')
    expect(readFileSync(join(picked, 'HOW-TO-RUN.md'), 'utf8')).toBe('mine too')
    expect(readFileSync(join(picked, 'HOW-TO-RUN-2.md'), 'utf8')).toContain('python3 main.py')
  })

  it('a folder that cannot be written says so plainly, without a system code', async () => {
    const id = project()
    writeFileSync(join(root, 'file'), 'x')
    picked = join(root, 'file', 'report')
    const e = await handlers()
      .saveFolder({ sessionId: id })
      .then(
        () => null,
        (x: Error) => x
      )
    expect(e?.message).toMatch(/couldn't be saved in/)
    expect(e?.message).not.toMatch(/ENOTDIR|EACCES/)
  })
})
