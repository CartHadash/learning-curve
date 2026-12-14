import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { PapersRepo } from '../../src/main/db/papers-repo'
import { LibraryRepo } from '../../src/main/db/library-repo'
import type { NewPastQuestion, QuestionPart } from '../../src/core/papers/types'

let papers: PapersRepo
let fileA: number
let fileB: number

const part = (label: string, marks: number): QuestionPart => ({
  label,
  prompt: `Part ${label}`,
  marks,
  kind: 'math',
  scheme: [{ code: 'M', marks, text: 'Uses the normal' }]
})

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  papers = new PapersRepo(db)
  const lib = new LibraryRepo(db)
  fileA = lib.upsertFile('/lib', { path: '/lib/May23 P1.pdf', size: 1, mtimeMs: 1 })
  fileB = lib.upsertFile('/lib', { path: '/lib/Nov23 P1.pdf', size: 1, mtimeMs: 1 })
})

describe('PapersRepo', () => {
  it('stores a past paper and its questions', () => {
    const p = papers.addPastPaper({
      fileId: fileA,
      subject: 'Math AA HL',
      paper: 'Paper 1',
      session: 'May 2023 TZ1'
    })
    papers.addPastQuestions(p.id, [
      {
        number: '1',
        pages: [2, 2],
        topic: 'Vectors',
        commandTerms: ['Find'],
        marks: 5,
        text: 'Q1',
        parts: [part('a', 5)],
        schemeSource: null,
        needsCheck: false
      },
      {
        number: '2',
        pages: [3, 4],
        topic: 'Calculus',
        commandTerms: ['Show that'],
        marks: 6,
        text: 'Q2',
        parts: [],
        schemeSource: null,
        needsCheck: true
      }
    ])
    expect(papers.listPastPapers()[0]).toMatchObject({
      subject: 'Math AA HL',
      session: 'May 2023 TZ1',
      status: 'pending'
    })
    const qs = papers.pastQuestions(p.id)
    expect(qs.map((q) => [q.number, q.pages, q.needsCheck])).toEqual([
      ['1', [2, 2], false],
      ['2', [3, 4], true]
    ])
    expect(qs[0].parts[0].scheme[0].code).toBe('M')
  })

  it('replaces a paper’s questions when it is imported again', () => {
    const p = papers.addPastPaper({
      fileId: fileA,
      subject: 'Math AA HL',
      paper: 'Paper 1',
      session: 'May 2023'
    })
    const q = {
      number: '1',
      pages: [1, 1] as [number, number],
      topic: 'Vectors',
      commandTerms: [],
      marks: 3,
      text: 'Q',
      parts: [],
      schemeSource: null,
      needsCheck: false
    }
    papers.addPastQuestions(p.id, [q, { ...q, number: '2' }])
    papers.addPastQuestions(p.id, [q])
    expect(papers.pastQuestions(p.id)).toHaveLength(1)
  })

  it('importing a paper again keeps its questions’ ids, so papers that reused them still match', () => {
    const p = papers.addPastPaper({ fileId: fileA, subject: 'S', paper: 'P1', session: 'May 23' })
    const q = {
      number: '1',
      pages: [1, 1] as [number, number],
      topic: 'Vectors',
      commandTerms: [],
      marks: 3,
      text: 'Q',
      parts: [],
      schemeSource: null,
      needsCheck: false
    }
    papers.addPastQuestions(p.id, [q, { ...q, number: '2' }])
    const before = papers.pastQuestions(p.id).map((x) => x.id)
    const other = papers.addPastPaper({
      fileId: fileB,
      subject: 'S',
      paper: 'P1',
      session: 'Nov 23'
    })
    papers.addPastQuestions(other.id, [q])
    papers.addPastQuestions(p.id, [
      { ...q, text: 'Q with scheme' },
      { ...q, number: '2' },
      { ...q, number: '3' }
    ])
    const after = papers.pastQuestions(p.id)
    expect(after.slice(0, 2).map((x) => x.id)).toEqual(before)
    expect(after.map((x) => x.number)).toEqual(['1', '2', '3'])
    expect(after[0].text).toBe('Q with scheme')
    papers.markDone(before[1], 2, new Date().toISOString())
    expect(papers.pastQuestions(p.id)[1].doneAt).not.toBeNull()
  })

  it('lists unseen questions by subject and topic, leaving out done ones', () => {
    const a = papers.addPastPaper({
      fileId: fileA,
      subject: 'Math AA HL',
      paper: 'Paper 1',
      session: 'May 2023'
    })
    const b = papers.addPastPaper({
      fileId: fileB,
      subject: 'Physics SL',
      paper: 'Paper 2',
      session: 'Nov 2023'
    })
    const q = {
      pages: [1, 1] as [number, number],
      commandTerms: [],
      marks: 4,
      text: 'Q',
      parts: [],
      schemeSource: null,
      needsCheck: false
    }
    papers.addPastQuestions(a.id, [
      { ...q, number: '1', topic: 'Vectors' },
      { ...q, number: '2', topic: 'Calculus' }
    ])
    papers.addPastQuestions(b.id, [{ ...q, number: '1', topic: 'Vectors' }])
    const [v1] = papers.unseenQuestions('Math AA HL', ['Vectors'])
    expect(v1.number).toBe('1')
    papers.markDone(v1.id, 3, '2026-11-18T10:00:00Z')
    expect(papers.unseenQuestions('Math AA HL', ['Vectors'])).toEqual([])
    expect(papers.unseenQuestions('Math AA HL')).toHaveLength(1)
  })

  it('a paper keeps its questions in order with their schemes', () => {
    const p = papers.createPaper({
      title: 'Vectors practice paper',
      description: 'Like P1',
      subject: 'Math AA HL',
      paper: 'Paper 1',
      topics: ['Vectors'],
      minutes: 30,
      calculator: false,
      mix: 'mixed',
      model: 'sonnet',
      effort: 'medium'
    })
    expect(p.status).toBe('writing')
    papers.addPaperQuestion(p.id, {
      topic: 'Vectors',
      parts: [part('a', 2), part('b', 4)],
      pastQuestionId: null,
      source: null
    })
    papers.addPaperQuestion(p.id, {
      topic: 'Vectors',
      parts: [part('a', 5)],
      pastQuestionId: null,
      source: null
    })
    papers.setPaperStatus(p.id, 'ready')
    expect(papers.getPaper(p.id)!.status).toBe('ready')
    const qs = papers.paperQuestions(p.id)
    expect(qs.map((q) => q.position)).toEqual([1, 2])
    expect(qs[0].parts.map((x) => x.marks)).toEqual([2, 4])
    expect(papers.paperMarks(p.id)).toBe(11)
  })

  it('an attempt keeps answers, photos and seconds used across saves', () => {
    const p = papers.createPaper({
      title: 'T',
      description: '',
      subject: 'S',
      paper: 'P1',
      topics: [],
      minutes: 30,
      calculator: true,
      mix: 'new',
      model: 'sonnet',
      effort: 'low'
    })
    const a = papers.startAttempt(p.id, 'app')
    papers.saveAttempt(a.id, {
      answers: { 'q1:a': { latex: '2' } },
      photos: { q1: ['/u/1.jpg'] },
      secondsUsed: 125
    })
    expect(papers.getAttempt(a.id)).toMatchObject({
      status: 'sitting',
      secondsUsed: 125,
      answers: { 'q1:a': { latex: '2' } },
      photos: { q1: ['/u/1.jpg'] }
    })
  })

  it('work cut off by a quit is marked failed at startup, so Retry shows', () => {
    const p = papers.createPaper({
      title: 'T',
      description: '',
      subject: 'S',
      paper: 'P1',
      topics: [],
      minutes: 30,
      calculator: true,
      mix: 'new',
      model: 'sonnet',
      effort: 'low'
    })
    const sitting = papers.startAttempt(p.id, 'app')
    const marking = papers.startAttempt(p.id, 'print')
    papers.setAttemptStatus(marking.id, 'marking')
    const past = papers.addPastPaper({
      fileId: fileA,
      subject: 'S',
      paper: 'P1',
      session: 'May 23'
    })
    papers.failInterrupted()
    expect(papers.getPaper(p.id)).toMatchObject({
      status: 'failed',
      error: expect.stringMatching(/interrupted/i)
    })
    expect(papers.getAttempt(marking.id)).toMatchObject({ status: 'failed' })
    expect(papers.getAttempt(sitting.id)?.status).toBe('sitting')
    expect(papers.getPastPaper(past.id)?.status).toBe('failed')
  })

  it('confirmed marks total per topic', () => {
    const p = papers.createPaper({
      title: 'T',
      description: '',
      subject: 'S',
      paper: 'P1',
      topics: [],
      minutes: 30,
      calculator: true,
      mix: 'new',
      model: 'sonnet',
      effort: 'low'
    })
    const q1 = papers.addPaperQuestion(p.id, {
      topic: 'Vectors',
      parts: [part('a', 4)],
      pastQuestionId: null,
      source: null
    })
    const q2 = papers.addPaperQuestion(p.id, {
      topic: 'Calculus',
      parts: [part('a', 6)],
      pastQuestionId: null,
      source: null
    })
    const a = papers.startAttempt(p.id, 'app')
    papers.setMarks(a.id, 'confirmed', [
      {
        questionId: q1.id,
        label: 'a',
        awarded: 3,
        codes: ['M1', 'A1'],
        comment: '',
        lost: 'Sign slip'
      },
      { questionId: q2.id, label: 'a', awarded: 6, codes: [], comment: '', lost: null }
    ])
    expect(papers.totalsByTopic(a.id)).toEqual([
      { topic: 'Vectors', awarded: 3, marks: 4 },
      { topic: 'Calculus', awarded: 6, marks: 6 }
    ])
  })
})

describe('paperFromPast', () => {
  it('makes a ready paper of the printed questions in order', () => {
    const pp = papers.addPastPaper({
      fileId: fileA,
      subject: 'Math AA HL',
      paper: 'Paper 1',
      session: 'May 2023 TZ1'
    })
    const q = (number: string, topic: string, marks: number): NewPastQuestion => ({
      number,
      pages: [1, 1],
      topic,
      commandTerms: [],
      marks,
      text: `Question ${number}`,
      parts: [part('a', marks)],
      schemeSource: 'file',
      needsCheck: false
    })
    papers.addPastQuestions(pp.id, [
      q('2', 'Vectors', 5),
      q('1', 'Sequences', 4),
      q('10', 'Vectors', 7)
    ])
    const paper = papers.paperFromPast(pp.id, {
      minutes: 16,
      calculator: false,
      model: 'sonnet',
      effort: 'medium'
    })
    expect(paper).toMatchObject({
      title: 'May 2023 TZ1 Paper 1',
      subject: 'Math AA HL',
      paper: 'Paper 1',
      status: 'ready',
      mix: 'past',
      minutes: 16,
      calculator: false,
      topics: ['Sequences', 'Vectors']
    })
    const qs = papers.paperQuestions(paper.id)
    expect(qs.map((x) => x.source)).toEqual([
      'May 2023 TZ1 Paper 1, question 1',
      'May 2023 TZ1 Paper 1, question 2',
      'May 2023 TZ1 Paper 1, question 10'
    ])
    expect(qs.every((x) => x.pastQuestionId !== null)).toBe(true)
    const empty = papers.addPastPaper({
      fileId: fileB,
      subject: 'Math AA HL',
      paper: 'Paper 2',
      session: 'Nov 2023'
    })
    expect(() =>
      papers.paperFromPast(empty.id, {
        minutes: 10,
        calculator: true,
        model: 'sonnet',
        effort: 'medium'
      })
    ).toThrow(/no questions/)
  })
})

describe('bank columns (migration 37)', () => {
  let db: ReturnType<typeof openDatabase>
  let repo: PapersRepo
  let file: number

  beforeEach(() => {
    db = openDatabase(':memory:')
    migrate(db)
    repo = new PapersRepo(db)
    file = new LibraryRepo(db).upsertFile('/lib', {
      path: '/lib/Made up pack.pdf',
      size: 1,
      mtimeMs: 1
    })
  })

  it('old rows read with kind paper and zero uses', () => {
    const r = db
      .prepare(
        `INSERT INTO past_papers (file_id, subject, paper, session, status, created_at)
         VALUES (?, 'Maths', 'Paper 1', 'May 2020', 'done', '2026-01-01')`
      )
      .run(file)
    const paperId = Number(r.lastInsertRowid)
    db.prepare(
      `INSERT INTO past_questions (past_paper_id, number, page_from, page_to, topic, command_terms,
         marks, text, parts, scheme_source, needs_check)
       VALUES (?, '1', 1, 1, 'Algebra', '[]', 4, 'Old question', '[]', NULL, 0)`
    ).run(paperId)
    expect(repo.getPastPaper(paperId)!.kind).toBe('paper')
    const [q] = repo.pastQuestions(paperId)
    expect(q).toMatchObject({
      useCount: 0,
      lastUsedAt: null,
      sourceKey: null,
      session: null,
      level: null,
      schemePages: null
    })
  })

  it('bank questions keep source key, level and scheme pages', () => {
    const p = repo.addPastPaper({
      fileId: file,
      subject: 'Maths',
      paper: 'Pack',
      session: '',
      kind: 'bank'
    })
    expect(p.kind).toBe('bank')
    repo.addPastQuestions(p.id, [
      {
        number: '3',
        pages: [4, 5],
        topic: '',
        commandTerms: [],
        marks: 6,
        text: 'Find the tenth term.',
        parts: [],
        schemeSource: null,
        needsCheck: false,
        sourceKey: 'X7',
        session: 'Nov 2019',
        level: 'SL',
        schemePages: [12, 13]
      }
    ])
    const [q] = repo.pastQuestions(p.id)
    expect(q).toMatchObject({
      sourceKey: 'X7',
      session: 'Nov 2019',
      level: 'SL',
      schemePages: [12, 13],
      useCount: 0,
      lastUsedAt: null
    })
  })
})

describe('re-split over an old import', () => {
  let db: ReturnType<typeof openDatabase>
  let repo: PapersRepo
  let file: number
  const q = (number: string, extra: Partial<NewPastQuestion> = {}): NewPastQuestion => ({
    number,
    pages: [1, 1],
    topic: '',
    commandTerms: [],
    marks: 0,
    text: `Made-up question ${number}.`,
    parts: [],
    schemeSource: null,
    needsCheck: false,
    ...extra
  })

  beforeEach(() => {
    db = openDatabase(':memory:')
    migrate(db)
    repo = new PapersRepo(db)
    file = new LibraryRepo(db).upsertFile('/lib', {
      path: '/lib/Made up P1.pdf',
      size: 1,
      mtimeMs: 1
    })
  })

  it('a guessed name and an empty session do not overwrite the old details', () => {
    const old = repo.addPastPaper({
      fileId: file,
      subject: 'Maths',
      paper: 'Paper 1',
      session: 'May 2019 TZ1',
      markschemeFileId: null
    })
    const again = repo.addPastPaper({
      fileId: file,
      subject: 'Maths',
      paper: 'Made up P1',
      session: '',
      kind: 'paper',
      detailsGuessed: true
    })
    expect(again).toMatchObject({ id: old.id, paper: 'Paper 1', session: 'May 2019 TZ1' })
  })

  it('old rows match by number, and rows with history are never deleted', () => {
    const p = repo.addPastPaper({ fileId: file, subject: 'Maths', paper: 'Paper 1', session: '' })
    repo.addPastQuestions(p.id, [
      q('1', { topic: 'Algebra', marks: 5, parts: [part('a', 5)] }),
      q('2'),
      q('3'),
      q('3'),
      q('7'),
      q('8'),
      q('9')
    ])
    const byNo = (n: string): number[] =>
      repo
        .pastQuestions(p.id)
        .filter((x) => x.number === n)
        .map((x) => x.id)
    const [one] = byNo('1')
    const [threeA, threeB] = byNo('3')
    repo.markDone(one, 5, '2026-01-02')
    repo.markDone(threeA, 1, '2026-01-02')
    repo.markDone(threeB, 2, '2026-01-03')
    db.prepare('UPDATE past_questions SET use_count = 1 WHERE id = ?').run(byNo('7')[0])
    const paper = repo.createPaper({
      title: 'Made up',
      description: '',
      subject: 'Maths',
      paper: 'Paper 1',
      topics: [],
      minutes: 30,
      calculator: false,
      mix: 'past',
      model: 'm',
      effort: 'e'
    })
    repo.addPaperQuestion(paper.id, {
      topic: '',
      parts: [],
      pastQuestionId: byNo('8')[0],
      source: null
    })

    repo.replaceBankQuestions(p.id, [
      q('1', { sourceKey: 'K1', session: 'Nov 2019' }),
      q('3', { sourceKey: 'K3', session: 'Nov 2019' })
    ])
    const after = repo.pastQuestions(p.id)
    // 1 matched by number alone: its marks, topic and retyped parts stay.
    expect(after.find((x) => x.id === one)).toMatchObject({
      sourceKey: 'K1',
      doneAt: '2026-01-02',
      score: 5,
      topic: 'Algebra',
      marks: 5
    })
    expect(after.find((x) => x.id === one)!.parts).toHaveLength(1)
    // Both old 3s keep their marks (two old rows: no unique match, neither is dropped).
    expect(
      after
        .filter((x) => x.number === '3' && x.doneAt)
        .map((x) => x.score)
        .sort()
    ).toEqual([1, 2])
    // 7 (used) and 8 (on a paper) are kept; 2 and 9 had no history and are gone.
    expect(after.map((x) => x.number).sort()).toEqual(['1', '3', '3', '3', '7', '8'])
  })

  it('a matched row keeps its topic when the new one is empty', () => {
    const p = repo.addPastPaper({
      fileId: file,
      subject: 'Maths',
      paper: 'Pack',
      session: '',
      kind: 'bank'
    })
    repo.replaceBankQuestions(p.id, [q('1', { sourceKey: 'K1' })])
    repo.setQuestionTopics(new Map([[repo.pastQuestions(p.id)[0].id, 'T1']]))
    repo.replaceBankQuestions(p.id, [q('1', { sourceKey: 'K1', text: 'Changed made-up text.' })])
    expect(repo.pastQuestions(p.id)[0]).toMatchObject({
      topic: 'T1',
      text: 'Changed made-up text.'
    })
  })

  it('a row marked scheme or other is hidden from lists and finders, and comes back', () => {
    const p = repo.addPastPaper({ fileId: file, subject: 'Maths', paper: 'Paper 1', session: '' })
    repo.addPastQuestions(p.id, [q('1', { topic: 'Algebra', parts: [part('a', 4)] })])
    repo.setPastPaperKind(p.id, 'other')
    expect(repo.getPastPaper(p.id)?.kind).toBe('other')
    expect(repo.listPastPapers()).toHaveLength(0)
    expect(repo.allPastQuestions()).toHaveLength(0)
    expect(repo.unseenQuestions('Maths')).toHaveLength(0)
    repo.setPastPaperKind(p.id, 'paper')
    expect(repo.listPastPapers()).toHaveLength(1)
    expect(repo.unseenQuestions('Maths')).toHaveLength(1)
  })
})

describe('findQuestions and markUsed (migration 38)', () => {
  let db: ReturnType<typeof openDatabase>
  let repo: PapersRepo
  let lib: LibraryRepo
  const q = (number: string, extra: Partial<NewPastQuestion> = {}): NewPastQuestion => ({
    number,
    pages: [1, 1],
    topic: 'T1',
    commandTerms: [],
    marks: 5,
    text: `Made-up question ${number}.`,
    parts: [],
    schemeSource: null,
    needsCheck: false,
    ...extra
  })
  const bank = (name: string, qs: NewPastQuestion[], kind: 'bank' | 'scheme' = 'bank'): void => {
    const file = lib.upsertFile('/lib', { path: `/lib/${name}.pdf`, size: 1, mtimeMs: 1 })
    const p = repo.addPastPaper({
      fileId: file,
      subject: 'Made-up Maths',
      subjectId: 'maths',
      paper: name,
      session: '',
      kind
    })
    repo.addPastQuestions(p.id, qs)
  }

  beforeEach(() => {
    db = openDatabase(':memory:')
    migrate(db)
    repo = new PapersRepo(db)
    lib = new LibraryRepo(db)
  })

  it('new columns read as not made yet', () => {
    bank('Pack A', [q('1')])
    const [found] = repo.findQuestions({ subjectId: 'maths' })
    expect(found).toMatchObject({ retype: null, showAs: null, hasFigure: false, crop: null })
  })

  it('least used first, repeats allowed when all are used', () => {
    bank('Pack A', [q('1'), q('2'), q('3')])
    const ids = repo.findQuestions({ subjectId: 'maths' }).map((x) => x.id)
    expect(ids).toHaveLength(3)
    // The order among equals is stable from call to call.
    expect(repo.findQuestions({ subjectId: 'maths' }).map((x) => x.id)).toEqual(ids)
    repo.markUsed([ids[0], ids[1]], '2026-12-01T00:00:00Z')
    repo.markUsed([ids[2]], '2026-12-02T00:00:00Z')
    repo.markUsed([ids[0]], '2026-12-03T00:00:00Z')
    // All used: the least used comes first, then the one used longest ago.
    expect(repo.findQuestions({ subjectId: 'maths' }).map((x) => x.id)).toEqual([
      ids[1],
      ids[2],
      ids[0]
    ])
    expect(repo.findQuestions({ subjectId: 'maths', limit: 1 })).toHaveLength(1)
    expect(
      repo.findQuestions({ subjectId: 'maths', excludeIds: [ids[1]] }).map((x) => x.id)
    ).toEqual([ids[2], ids[0]])
  })

  it('marks range, level and topic filters', () => {
    bank('Pack A', [
      q('1', { marks: 4, level: 'SL', topic: 'T1' }),
      q('2', { marks: 8, level: 'HL', topic: 'T1' }),
      q('3', { marks: 6, topic: 'T2' }),
      q('4', { marks: 6, topic: 'T10' })
    ])
    const nums = (o: Parameters<PapersRepo['findQuestions']>[0]): string[] =>
      repo
        .findQuestions(o)
        .map((x) => x.number)
        .sort()
    expect(nums({ subjectId: 'maths', marks: [5, 8] })).toEqual(['2', '3', '4'])
    // A question with no level (from a past paper) suits either level.
    expect(nums({ subjectId: 'maths', level: 'SL' })).toEqual(['1', '3', '4'])
    expect(nums({ subjectId: 'maths', level: 'HL' })).toEqual(['2', '3', '4'])
    // Topics match exact codes, so T1 does not bring T10.
    expect(nums({ subjectId: 'maths', topics: ['T1'] })).toEqual(['1', '2'])
    expect(nums({ subjectId: 'other' })).toEqual([])
  })

  it('only papers and banks are offered, and a name finds rows without a subject id', () => {
    bank('Scheme', [q('1')], 'scheme')
    expect(repo.findQuestions({ subjectId: 'maths' })).toHaveLength(0)
    const file = lib.upsertFile('/lib', { path: '/lib/Old.pdf', size: 1, mtimeMs: 1 })
    const p = repo.addPastPaper({
      fileId: file,
      subject: 'Made-up Maths',
      paper: 'P1',
      session: ''
    })
    repo.addPastQuestions(p.id, [q('9')])
    expect(repo.findQuestions({ subjectId: 'maths' })).toHaveLength(0)
    expect(
      repo.findQuestions({ subjectId: 'maths', subject: 'Made-up Maths' }).map((x) => x.number)
    ).toEqual(['9'])
  })

  it('markUsed bumps count and date', () => {
    bank('Pack A', [q('1')])
    const [first] = repo.findQuestions({ subjectId: 'maths' })
    repo.markUsed([first.id], '2026-12-05T10:00:00Z')
    repo.markUsed([first.id], '2026-12-06T10:00:00Z')
    expect(repo.getPastQuestion(first.id)).toMatchObject({
      useCount: 2,
      lastUsedAt: '2026-12-06T10:00:00Z'
    })
    repo.markUsed([], '2026-12-07T10:00:00Z')
  })
})
