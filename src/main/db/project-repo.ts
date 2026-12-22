import type { Db } from './connection'
import type { ProjectFile, ProjectTest, TestMatch } from '../../core/project/project'

export type { ProjectFile, ProjectTest, TestMatch } from '../../core/project/project'
import { transaction } from './connection'

/** Whose project files these are: a lesson's own project, or a practice working on a copy. */
export interface Owner {
  kind: 'lesson' | 'practice'
  /** The session id of that lesson or practice. */
  id: string
}

export type NewProjectTest = Omit<ProjectTest, 'id'>

/** The most one project file may hold, in bytes. */
export const FILE_LIMIT = 64 * 1024
/** The most all of one project's files may hold together, in bytes. */
export const PROJECT_LIMIT = 512 * 1024

/** A write that would make a file or the whole project too big. The message names the file. */
export class ProjectLimitError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProjectLimitError'
  }
}

const bytes = (s: string): number => Buffer.byteLength(s, 'utf8')
const now = (): string => new Date().toISOString()

/**
 * A relative path inside the project folder, with forward slashes. Throws on anything that could
 * point outside it (absolute paths, `..`, backslashes) or is empty.
 */
export function checkProjectPath(path: string): string {
  const parts = path.split('/')
  if (
    path.length === 0 ||
    path.length > 200 ||
    path.startsWith('/') ||
    path.includes('\\') ||
    path.includes('\0') ||
    parts.some((p) => p === '' || p === '.' || p === '..')
  )
    throw new Error(`"${path}" is not a file path inside the project.`)
  return path
}

/** A path as the Mac's disk compares it: capitals don't count, nor how an é is put together. */
export const foldPath = (path: string): string => path.normalize('NFC').toLowerCase()

/** The path among `others` that is the same file as `path` on the Mac's disk, or null. */
export function samePath(path: string, others: Iterable<string>): string | null {
  const a = foldPath(path)
  for (const other of others) if (foldPath(other) === a) return other
  return null
}

/**
 * The path among `others` that `path` can't sit beside in a real folder: one that differs only by
 * case (the Mac's disk treats them as one file), or one that needs `path` as a folder (or back:
 * `a` and `a/b`). Null when there is none.
 */
export function pathClash(path: string, others: Iterable<string>): string | null {
  const a = foldPath(path)
  for (const other of others) {
    if (other === path) continue
    const b = foldPath(other)
    if (a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)) return other
  }
  return null
}

function checkNoClash(path: string, others: Iterable<string>): void {
  const other = pathClash(path, others)
  if (other !== null)
    throw new Error(
      `"${path}" clashes with ${other}: two files can't differ only in capitals, and a file can't share a name with a folder.`
    )
}

/** A file's size in bytes, or a ProjectLimitError when one file is too big. */
function checkFileSize(path: string, content: string): number {
  const size = bytes(content)
  if (size > FILE_LIMIT)
    throw new ProjectLimitError(
      `${path} is ${Math.ceil(size / 1024)} KB; a project file can hold at most ${FILE_LIMIT / 1024} KB.`
    )
  return size
}

type Row = Record<string, unknown>

const toFile = (r: Row): ProjectFile => ({
  path: r.path as string,
  content: r.content as string,
  given: r.given === 1,
  updatedAt: r.updated_at as string
})

const toTest = (r: Row): ProjectTest => ({
  id: r.id as number,
  name: r.name as string,
  input: r.input as string,
  expected: r.expected as string,
  match: r.match as TestMatch,
  source: r.source as ProjectTest['source']
})

/** A project's files and its input/output tests, kept in the database with the lesson. */
export class ProjectRepo {
  constructor(private readonly db: Db) {}

  files(owner: Owner): ProjectFile[] {
    return (
      this.db
        .prepare('SELECT * FROM project_files WHERE owner_kind = ? AND owner_id = ? ORDER BY path')
        .all(owner.kind, owner.id) as Row[]
    ).map(toFile)
  }

  /** Writes (or replaces) one file. `given` marks a file the tutor provides. */
  writeFile(owner: Owner, path: string, content: string, given: boolean): ProjectFile {
    checkProjectPath(path)
    checkNoClash(
      path,
      this.files(owner).map((f) => f.path)
    )
    this.checkSize(owner, path, content)
    const t = now()
    this.db
      .prepare(
        `INSERT INTO project_files (owner_kind, owner_id, path, content, given, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (owner_kind, owner_id, path)
         DO UPDATE SET content = excluded.content, given = excluded.given, updated_at = excluded.updated_at`
      )
      .run(owner.kind, owner.id, path, content, given ? 1 : 0, t)
    return { path, content, given, updatedAt: t }
  }

  /** The learner's edit: the file becomes theirs, so it loses its "given" label. */
  editFile(owner: Owner, path: string, content: string): ProjectFile {
    return this.writeFile(owner, path, content, false)
  }

  tests(owner: Owner): ProjectTest[] {
    return (
      this.db
        .prepare('SELECT * FROM project_tests WHERE owner_kind = ? AND owner_id = ? ORDER BY id')
        .all(owner.kind, owner.id) as Row[]
    ).map(toTest)
  }

  addTest(owner: Owner, t: NewProjectTest): ProjectTest {
    const r = this.db
      .prepare(
        `INSERT INTO project_tests (owner_kind, owner_id, name, input, expected, match, source)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(owner.kind, owner.id, t.name, t.input, t.expected, t.match, t.source)
    return { ...t, id: Number(r.lastInsertRowid) }
  }

  /** Copies one owner's files and tests to another (a practice on a finished project). */
  copy(from: Owner, to: Owner): void {
    transaction(this.db, () => {
      this.remove(to)
      this.db
        .prepare(
          `INSERT INTO project_files (owner_kind, owner_id, path, content, given, updated_at)
           SELECT ?, ?, path, content, given, updated_at FROM project_files
           WHERE owner_kind = ? AND owner_id = ?`
        )
        .run(to.kind, to.id, from.kind, from.id)
      this.db
        .prepare(
          `INSERT INTO project_tests (owner_kind, owner_id, name, input, expected, match, source)
           SELECT ?, ?, name, input, expected, match, source FROM project_tests
           WHERE owner_kind = ? AND owner_id = ? ORDER BY id`
        )
        .run(to.kind, to.id, from.kind, from.id)
    })
  }

  remove(owner: Owner): void {
    transaction(this.db, () => {
      this.db
        .prepare('DELETE FROM project_files WHERE owner_kind = ? AND owner_id = ?')
        .run(owner.kind, owner.id)
      this.db
        .prepare('DELETE FROM project_tests WHERE owner_kind = ? AND owner_id = ?')
        .run(owner.kind, owner.id)
    })
  }

  /** One file, or null when the project has no such file. */
  file(owner: Owner, path: string): ProjectFile | null {
    const r = this.db
      .prepare('SELECT * FROM project_files WHERE owner_kind = ? AND owner_id = ? AND path = ?')
      .get(owner.kind, owner.id, path) as Row | undefined
    return r ? toFile(r) : null
  }

  /**
   * Throws (a ProjectLimitError naming the file, or a path error or clash) when writing all of these
   * would break a limit. Nothing is written.
   */
  checkWrites(owner: Owner, files: Array<{ path: string; content: string }>): void {
    const paths = this.files(owner).map((f) => f.path)
    for (const f of files) {
      checkProjectPath(f.path)
      checkFileSize(f.path, f.content)
      checkNoClash(f.path, paths)
      paths.push(f.path)
    }
    const replaced = new Set(files.map((f) => f.path))
    const total =
      this.files(owner)
        .filter((f) => !replaced.has(f.path))
        .reduce((sum, f) => sum + bytes(f.content), 0) +
      files.reduce((sum, f) => sum + bytes(f.content), 0)
    if (total > PROJECT_LIMIT)
      throw new ProjectLimitError(
        `These files would make the project bigger than ${PROJECT_LIMIT / 1024} KB in all.`
      )
  }

  private checkSize(owner: Owner, path: string, content: string): void {
    const size = checkFileSize(path, content)
    const others = this.files(owner)
      .filter((f) => f.path !== path)
      .reduce((sum, f) => sum + bytes(f.content), 0)
    if (others + size > PROJECT_LIMIT)
      throw new ProjectLimitError(
        `Writing ${path} would make the project bigger than ${PROJECT_LIMIT / 1024} KB in all.`
      )
  }
}
