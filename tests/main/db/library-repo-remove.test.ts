import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../../src/main/db/connection'
import { migrate } from '../../../src/main/db/migrations'
import { LibraryRepo } from '../../../src/main/db/library-repo'
import { FileJobsRepo } from '../../../src/main/db/file-jobs-repo'
import { PapersRepo } from '../../../src/main/db/papers-repo'
import { SectionsRepo } from '../../../src/main/db/sections-repo'
import { GraphRepo } from '../../../src/main/db/graph-repo'
import { SessionsRepo } from '../../../src/main/db/sessions-repo'

// Made-up data only.
let db: Db
let lib: LibraryRepo
let jobs: FileJobsRepo
let papers: PapersRepo

const count = (sql: string, ...args: Array<string | number>): number =>
  (db.prepare(sql).get(...args) as { n: number }).n

/** A file with everything the pipeline leaves behind: pages, a job, a past paper, sections. */
function fullFile(path: string): number {
  const id = lib.upsertFile('', { path, size: 10, mtimeMs: 1 })
  lib.addPages(id, [
    { page: 1, text: 'Stars are born in clouds of gas' },
    { page: 2, text: 'A second page' }
  ])
  lib.setFileIndexed(id, 2)
  lib.addScans(id, [2])
  lib.savePageRead(id, 2, 'read', 'read')
  const paper = papers.addPastPaper({ fileId: id, subject: 'Physics', paper: 'P1', session: 'May' })
  papers.addPastQuestions(paper.id, [
    {
      number: '1',
      pages: [1, 1],
      topic: 'Stars',
      commandTerms: [],
      marks: 2,
      text: 'Q1',
      parts: [],
      schemeSource: null,
      needsCheck: false
    }
  ])
  jobs.upsert(id, { kind: 'paper', stage: 'done', pastPaperId: paper.id })
  new SectionsRepo(db).replace(id, null, [{ title: 'Intro', from: 1, to: 2 }])
  return id
}

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  lib = new LibraryRepo(db)
  jobs = new FileJobsRepo(db)
  papers = new PapersRepo(db)
})

describe('LibraryRepo.removeDocument', () => {
  it('removes pages, scans, page reads, the job, its past paper and questions, its sections and the library row', () => {
    const id = fullFile('/files/notes.pdf')
    lib.removeDocument(id)
    expect(lib.getFile(id)).toBeNull()
    expect(count('SELECT COUNT(*) AS n FROM library_pages WHERE file_id = ?', id)).toBe(0)
    expect(count('SELECT COUNT(*) AS n FROM library_scans WHERE file_id = ?', id)).toBe(0)
    expect(count('SELECT COUNT(*) AS n FROM page_reads WHERE file_id = ?', id)).toBe(0)
    expect(count('SELECT COUNT(*) AS n FROM file_jobs WHERE file_id = ?', id)).toBe(0)
    expect(count('SELECT COUNT(*) AS n FROM past_papers')).toBe(0)
    expect(count('SELECT COUNT(*) AS n FROM past_questions')).toBe(0)
    expect(count('SELECT COUNT(*) AS n FROM file_sections WHERE file_id = ?', id)).toBe(0)
    expect(lib.search('stars', 5)).toEqual([])
  })

  it('leaves other files alone, and forgets it as another file’s markscheme', () => {
    const scheme = fullFile('/files/scheme.pdf')
    const paper = fullFile('/files/paper.pdf')
    jobs.upsert(paper, { schemeFileId: scheme })
    db.prepare('UPDATE past_papers SET markscheme_file_id = ? WHERE file_id = ?').run(scheme, paper)
    lib.removeDocument(scheme)
    expect(lib.getFile(paper)).not.toBeNull()
    expect(jobs.get(paper)?.schemeFileId).toBeNull()
    expect(
      count('SELECT COUNT(*) AS n FROM past_papers WHERE markscheme_file_id IS NOT NULL')
    ).toBe(0)
    expect(count('SELECT COUNT(*) AS n FROM past_papers')).toBe(1)
    expect(lib.search('stars', 5).map((h) => h.fileId)).toEqual([paper])
  })

  it('removes ideas whose only source is the file, and keeps shared ones', () => {
    const id = fullFile('/files/notes.pdf')
    const graph = new GraphRepo(db)
    const sessions = new SessionsRepo(db)
    const lesson = sessions.createSession('Stars', 'sonnet')
    const from = { kind: 'file' as const, sourceId: String(id) }
    const only = graph.addProposition('Stars form in gas clouds', from).id
    const shared = graph.addProposition('Fusion makes stars shine', from).id
    graph.addSource(shared, { kind: 'session', sourceId: lesson.id })
    lib.removeDocument(id)
    expect(graph.has(only)).toBe(false)
    expect(graph.has(shared)).toBe(true)
    expect(
      count(
        "SELECT COUNT(*) AS n FROM provenance WHERE kind = 'file' AND source_id = ?",
        String(id)
      )
    ).toBe(0)
  })

  it('forgets the file’s idea run, so a new file with a reused id (or a re-import) is read again', () => {
    const graph = new GraphRepo(db)
    const id = fullFile('/files/notes.pdf')
    graph.finishRun('file', String(id), { added: 2, reused: 0 })
    lib.removeDocument(id)
    expect(graph.getRun('file', String(id))).toBeNull()
    // A lesson-linked file that stays as a row loses its run too.
    const kept = fullFile('/files/kept.pdf')
    const sessions = new SessionsRepo(db)
    sessions.addSource(sessions.createSession('Stars', 'sonnet').id, kept)
    graph.finishRun('file', String(kept), { added: 1, reused: 0 })
    lib.removeDocument(kept)
    expect(graph.getRun('file', String(kept))).toBeNull()
  })

  it('a paper made from the file’s questions forgets them, so a reused id never points at another paper’s question', () => {
    const id = fullFile('/files/paper.pdf')
    const pastId = papers.listPastPapers()[0].id
    const made = papers.paperFromPast(pastId, {
      minutes: 60,
      calculator: false,
      model: 'sonnet',
      effort: 'medium'
    })
    lib.removeDocument(id)
    expect(papers.paperQuestions(made.id).map((q) => q.pastQuestionId)).toEqual([null])
    // A new paper's question may take the old id; the made paper still points at nothing.
    fullFile('/files/other.pdf')
    expect(papers.paperQuestions(made.id).map((q) => q.pastQuestionId)).toEqual([null])
  })

  it('a file a lesson uses keeps its library row (outside his folders) and its text, so the lesson still reads it', () => {
    const id = fullFile('/files/notes.pdf')
    const sessions = new SessionsRepo(db)
    const lesson = sessions.createSession('Stars', 'sonnet')
    sessions.addSource(lesson.id, id)
    db.prepare(
      "INSERT INTO page_refs (session_id, message_seq, file_id, page, kind) VALUES (?, 1, ?, 1, 'read')"
    ).run(lesson.id, id)
    lib.removeDocument(id)
    expect(lib.getFile(id)?.folder).toBe('')
    expect(lib.readPages(id, [1]).map((p) => p.text)).toEqual(['Stars are born in clouds of gas'])
    expect(count('SELECT COUNT(*) AS n FROM session_sources WHERE file_id = ?', id)).toBe(1)
    expect(count('SELECT COUNT(*) AS n FROM page_refs WHERE file_id = ?', id)).toBe(1)
    // Gone from the imported list and the exam papers, though.
    expect(count('SELECT COUNT(*) AS n FROM file_jobs WHERE file_id = ?', id)).toBe(0)
    expect(count('SELECT COUNT(*) AS n FROM past_papers')).toBe(0)
    expect(count('SELECT COUNT(*) AS n FROM file_sections WHERE file_id = ?', id)).toBe(0)
  })

  it('never deletes the file on disk', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lc-remove-'))
    const path = join(dir, 'notes.pdf')
    writeFileSync(path, 'made-up pdf')
    const id = fullFile(path)
    lib.removeDocument(id)
    expect(existsSync(path)).toBe(true)
    // And one a lesson uses, which stays in the library, is left alone too.
    const kept = fullFile(join(dir, 'kept.pdf'))
    writeFileSync(join(dir, 'kept.pdf'), 'made-up pdf')
    const lesson = new SessionsRepo(db).createSession('Stars', 'sonnet')
    new SessionsRepo(db).addSource(lesson.id, kept)
    lib.removeDocument(kept)
    expect(existsSync(join(dir, 'kept.pdf'))).toBe(true)
  })

  it('removing a missing file works, and so does removing one twice', () => {
    expect(() => lib.removeDocument(9999)).not.toThrow()
    const id = fullFile('/files/notes.pdf')
    lib.removeDocument(id)
    expect(() => lib.removeDocument(id)).not.toThrow()
  })
})

describe('PapersRepo.removePastPaper', () => {
  it('papers made from its questions forget the link', () => {
    fullFile('/files/paper.pdf')
    const pastId = papers.listPastPapers()[0].id
    const opts = { minutes: 60, calculator: false, model: 'sonnet', effort: 'medium' }
    const made = papers.paperFromPast(pastId, opts)
    papers.removePastPaper(pastId)
    expect(papers.paperQuestions(made.id).map((q) => q.pastQuestionId)).toEqual([null])
  })
})

describe('LibraryRepo.removeFiles', () => {
  it('forgets each removed file’s idea run, so a new file with a reused id is read again', () => {
    const graph = new GraphRepo(db)
    const id = fullFile('/files/notes.pdf')
    graph.finishRun('file', String(id), { added: 2, reused: 0 })
    lib.removeFiles(['/files/notes.pdf'])
    expect(lib.getFile(id)).toBeNull()
    expect(graph.getRun('file', String(id))).toBeNull()
  })

  it('takes everything an imported file brought with it, as removing it by hand does', () => {
    const id = fullFile('/files/notes.pdf')
    lib.removeFiles(['/files/notes.pdf'])
    expect(count('SELECT COUNT(*) AS n FROM file_jobs WHERE file_id = ?', id)).toBe(0)
    expect(count('SELECT COUNT(*) AS n FROM past_papers')).toBe(0)
    expect(count('SELECT COUNT(*) AS n FROM past_questions')).toBe(0)
    expect(count('SELECT COUNT(*) AS n FROM file_sections WHERE file_id = ?', id)).toBe(0)
    expect(count("SELECT COUNT(*) AS n FROM provenance WHERE kind = 'file'")).toBe(0)
  })

  it('a file a lesson uses stays as a row outside his folders, with its text, so the lesson still reads it', () => {
    const id = fullFile('/files/notes.pdf')
    const sessions = new SessionsRepo(db)
    const lesson = sessions.createSession('Stars', 'sonnet')
    sessions.addSource(lesson.id, id)
    lib.removeFiles(['/files/notes.pdf'])
    expect(lib.getFile(id)?.folder).toBe('')
    expect(lib.readPages(id, [1]).map((p) => p.text)).toEqual(['Stars are born in clouds of gas'])
    expect(count('SELECT COUNT(*) AS n FROM past_papers')).toBe(0)
  })

  it('a path that was never in the library is ignored', () => {
    expect(() => lib.removeFiles(['/nowhere.pdf'])).not.toThrow()
  })
})

describe('PapersRepo.addPastQuestions', () => {
  it('a question gone on a re-import leaves papers made from it pointing at nothing', () => {
    fullFile('/files/paper.pdf')
    const pastId = papers.listPastPapers()[0].id
    const opts = { minutes: 60, calculator: false, model: 'sonnet', effort: 'medium' }
    const made = papers.paperFromPast(pastId, opts)
    const q2 = {
      number: '2',
      pages: [1, 1] as [number, number],
      topic: 'Stars',
      commandTerms: [],
      marks: 1,
      text: 'Q2',
      parts: [],
      schemeSource: null,
      needsCheck: false
    }
    papers.addPastQuestions(pastId, [q2])
    expect(papers.paperQuestions(made.id).map((q) => q.pastQuestionId)).toEqual([null])
  })
})
