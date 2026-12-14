import { describe, expect, it } from 'vitest'
import { matchSchemePages, splitByRules } from '../../../src/core/pipeline/split-rules'

const page = (n: number, ...lines: string[]): { page: number; text: string } => ({
  page: n,
  text: lines.join('\n')
})

const barPack = [
  page(1, 'Contents', 'Q1 Nov 2017 SL Q3 Made-up sequences . . . . . . . . 2'),
  page(
    2,
    'Q1 Nov 2017 · SL · Question 3 T1 Made-up sequences — Nth term',
    'A made-up sequence starts 2, 5, 8.',
    '(a) Find the tenth term. [2]',
    '(b) Find the sum of the first ten terms. [3]',
    '5 marks',
    'Q2 May 2019 TZ1 · HL · Question 7 T2 Made-up functions — Inverses',
    'Let f(x) = 3x + 1 for a made-up domain.',
    '(a) Find the inverse. [2]',
    '. . . . . . . . . . . .',
    'Do not write solutions on this page.'
  ),
  page(3, '(b) Hence solve a made-up equation. [4]', '6 marks', '– 3 –'),
  page(
    4,
    'Q3 Nov 2020 · SL · Question 1 T1 Made-up sequences — Sums',
    'Work out a made-up sum. [4]',
    '4 marks',
    'X19/5/MADEUP/SP1/ENG/TZ0/XX'
  )
]

describe('splitByRules', () => {
  it('bar pack: three questions with keys, sessions, levels, marks, hints and page ranges', () => {
    const { questions, unsplit } = splitByRules(barPack)
    expect(unsplit).toEqual([])
    expect(
      questions.map((q) => [q.number, q.sourceKey, q.session, q.level, q.marks, q.pages, q.sure])
    ).toEqual([
      ['3', 'Q1', 'Nov 2017', 'SL', 5, [2, 2], true],
      ['7', 'Q2', 'May 2019 TZ1', 'HL', 6, [2, 3], true],
      ['1', 'Q3', 'Nov 2020', 'SL', 4, [4, 4], true]
    ])
    expect(questions.map((q) => q.topicHint)).toEqual([
      'T1 Made-up sequences',
      'T2 Made-up functions',
      'T1 Made-up sequences'
    ])
    expect(questions[1].text).toContain('Find the inverse.')
    expect(questions[1].text).toContain('Hence solve a made-up equation.')
    expect(questions[0].text).not.toContain('Let f(x)')
  })

  it('exam paper: numbering with maximum marks', () => {
    const { questions, unsplit } = splitByRules([
      page(1, 'Candidate session number', 'Instructions to candidates'),
      page(
        2,
        '1. [Maximum mark: 5]',
        'A made-up line passes through two points.',
        '(a) Find its gradient. [2]',
        '(b) Find its intercept. [3]',
        '2. [Maximum mark: 4]',
        'Solve a made-up equation. [4]'
      ),
      page(3, 'Do not write solutions on this page.', '– 3 –')
    ])
    expect(questions.map((q) => [q.number, q.marks, q.pages, q.sourceKey, q.level])).toEqual([
      ['1', 5, [2, 2], null, null],
      ['2', 4, [2, 3], null, null]
    ])
    expect(unsplit).toEqual([])
  })

  it('sure is false when part marks do not add up', () => {
    const { questions } = splitByRules([
      page(1, '3. [Maximum mark: 7]', '(a) Made-up part. [2]', '(b) Another made-up part. [3]')
    ])
    expect(questions[0]).toMatchObject({ number: '3', marks: 7, sure: false })
  })

  it('pack marks come from an "N marks" line end, not from a mention in the text', () => {
    const { questions } = splitByRules([
      page(
        1,
        'Q1 Nov 2018 · SL · Question 5 T1 Made-up — A',
        'A made-up rule gives 2 marks for each correct step.',
        '(a) Use it. [4]',
        '4 marks'
      ),
      page(
        2,
        'Q2 Nov 2018 · SL · Question 6 T1 Made-up — B',
        'Another made-up question. [3]',
        '3 marks'
      )
    ])
    expect(questions.map((q) => q.marks)).toEqual([4, 3])
  })

  it('cleans dot leaders and footer codes from text', () => {
    const { questions } = splitByRules(barPack)
    const all = questions.map((q) => q.text).join('\n')
    expect(all).not.toMatch(/\. \. \. \./)
    expect(all).not.toContain('Do not write solutions')
    expect(all).not.toContain('– 3 –')
    expect(all).not.toContain('X19/5/MADEUP')
  })

  it('pack: marks above the question, a bar without its key, the question running to the next bar', () => {
    const { questions, unsplit } = splitByRules([
      page(
        1,
        'Q1 Nov 2017 · HL · Question 2 T1 Made-up — A',
        'Made-up note. 6 marks',
        '2. [Maximum mark: 6]',
        'Start of a made-up question.'
      ),
      page(2, 'Rest of the made-up question. [6]'),
      page(
        3,
        'Nov 2016 · SL · Question 4 9 marks',
        'T2 Other made-up — B',
        '4. [Maximum mark: 9]',
        'Third made-up question. [9]'
      )
    ])
    expect(unsplit).toEqual([])
    expect(questions).toHaveLength(2)
    expect(questions[0]).toMatchObject({ sourceKey: 'Q1', marks: 6, pages: [1, 2], sure: true })
    expect(questions[1]).toMatchObject({
      sourceKey: 'Nov 2016 SL Q4',
      marks: 9,
      topicHint: 'T2 Other made-up'
    })
  })

  it('coverage: every page after the first question is in a question or in unsplit', () => {
    const pages = [
      page(1, 'Contents of a made-up pack'),
      page(2, 'Q1 Nov 2017 · SL · Question 2 T1 Made-up — A', 'Made-up question. [4]', '4 marks'),
      page(3, 'Some made-up reading about the history of numbers, not a question.'),
      page(4, 'Q2 May 2018 · SL · Question 5 T1 Made-up — B', 'Another made-up question. [3]'),
      page(5, '3 marks'),
      page(6, 'A made-up closing note.')
    ]
    const { questions, unsplit } = splitByRules(pages)
    // In a pack a question runs to the next bar, so prose pages join the question before them.
    expect(unsplit).toEqual([])
    const covered = new Set(unsplit)
    for (const q of questions) for (let p = q.pages[0]; p <= q.pages[1]; p++) covered.add(p)
    for (let p = 2; p <= 6; p++) expect(covered.has(p)).toBe(true)
  })

  it('exam paper: a prose page between finished questions is unsplit', () => {
    const { unsplit } = splitByRules([
      page(1, '1. [Maximum mark: 4]', 'A made-up question. [4]'),
      page(2, 'Made-up instructions that belong to no question.'),
      page(3, '2. [Maximum mark: 3]', 'Another made-up question. [3]')
    ])
    expect(unsplit).toEqual([2])
  })

  it('finds no questions in a file without either shape', () => {
    const { questions, unsplit } = splitByRules([
      page(1, 'A made-up scanned worksheet.'),
      page(2, 'More made-up text.')
    ])
    expect(questions).toEqual([])
    expect(unsplit).toEqual([1, 2])
  })
})

describe('matchSchemePages', () => {
  it("finds each key's scheme range and returns null for a missing one", () => {
    const { questions } = splitByRules(barPack)
    const scheme = [
      page(1, 'Made-up markscheme'),
      page(2, 'Q1 Nov 2017 · SL · Question 3 T1 Made-up sequences — Nth term', 'M1 A1'),
      page(3, 'more working A1'),
      page(4, 'Q3 Nov 2020 · SL · Question 1 T1 Made-up sequences — Sums', 'M1 A1 A1')
    ]
    expect(matchSchemePages(questions, scheme)).toEqual([[2, 3], null, [4, 4]])
  })

  it('matches exam questions by number', () => {
    const { questions } = splitByRules([
      page(1, '1. [Maximum mark: 2]', 'Made-up. [2]', '2. [Maximum mark: 3]', 'Made-up. [3]')
    ])
    const scheme = [
      page(1, 'Markscheme'),
      page(2, '1. (a) M1 A1'),
      page(3, '2. [Maximum mark: 3]', 'M1 A1 A1')
    ]
    expect(matchSchemePages(questions, scheme)).toEqual([
      [2, 2],
      [3, 3]
    ])
  })
})
