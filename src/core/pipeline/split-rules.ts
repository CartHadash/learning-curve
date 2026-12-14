/**
 * Splitting question packs and exam papers into questions by rules, with no model.
 */

/** The bar over each question in a topic-sorted pack: "N7 Nov 2018 · SL · Question 3", or with
 * a time zone, "N2 May 2021 TZ1 · HL · Question 2". Groups: key, session, level, number. The key
 * is optional: text extraction sometimes puts it on another line. */
export const QUESTION_BAR =
  /^(?:([A-Z]{1,2}\d+)\s+)?((?:May|Nov)\s+\d{4}(?:\s+TZ\d)?)\s+·\s+(SL|HL)\s+·\s+Question\s+(\d+)/m

/** An exam paper's question heading: "3. [Maximum mark: 6]". Groups: number, marks. */
const EXAM_START = /^(\d{1,2})\.\s*\[Maximum mark:\s*(\d+)\]/gm
/** A question's heading in an exam markscheme: "3. [Maximum mark: 6]" or "3. (a)". */
const EXAM_SCHEME_START = /^(\d{1,2})\.\s*(?:\[Maximum mark|\(a\))/gm
/** Bars anywhere, also when text extraction ran lines together. */
const BAR_ANYWHERE = new RegExp(`(?<![A-Za-z0-9])${QUESTION_BAR.source.replace(/^\^/, '')}`, 'g')
/** A sub-topic hint on a bar: "N1 Sequences & series — …". */
const HINT = /(?<![A-Za-z0-9])([A-Z]{1,2}\d{1,2} [^—\n]{2,80}?) — /
/** The key that pairs a pack question with its scheme, the same with or without the bar's key. */
const matchKey = (s: { session: string | null; level: string | null; number: string }): string =>
  `${s.session}|${s.level}|${s.number}`
/** The total under a pack question: "6 marks" at a line end (a fallback after "[Maximum mark: N]"). */
const TOTAL_MARKS = /(?<![\d.])(\d+)\s+marks?\s*$/im
const PART_MARKS = /\[(\d+)\]/g

export interface RuleQuestion {
  number: string
  sourceKey: string | null
  session: string | null
  level: 'SL' | 'HL' | null
  marks: number | null
  pages: [number, number]
  text: string
  topicHint: string | null
  /** The marks were found and its part marks add up to them (or it has none). */
  sure: boolean
}

type Page = { page: number; text: string }

/** Where a question starts: its page, where its heading begins and where its text begins. */
interface Start {
  page: number
  at: number
  bodyAt: number
  number: string
  sourceKey: string | null
  session: string | null
  level: 'SL' | 'HL' | null
  marks: number | null
  topicHint: string | null
}

/** Removes what is printed on the page but is not the question: dot leaders, answer-space
 * notes, page footers and paper codes. */
export function cleanText(text: string): string {
  return text
    .replace(/(?:\. ){5,}\.?/g, '')
    .replace(/Do not write solutions on this page\./g, '')
    .replace(/[–-]\s*\d{1,3}\s*[–-](?=\s*$|\s*\n)/gm, '')
    .replace(/\b[A-Z]\d{2}\/\d\/[A-Z]{3,}\/[A-Z0-9]+\/[A-Z]{3}(?:\/[A-Z0-9]{2,3})*/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .join('\n')
}

function barStarts(pages: Page[]): Start[] {
  const out: Start[] = []
  for (const p of pages)
    for (const m of p.text.matchAll(BAR_ANYWHERE)) {
      const at = m.index ?? 0
      const lineEnd = p.text.indexOf('\n', at)
      const rest = p.text.slice(at + m[0].length, lineEnd === -1 ? undefined : lineEnd)
      const session = m[2].replace(/\s+/g, ' ')
      const level = m[3] as 'SL' | 'HL'
      const nextBar = p.text.slice(at + m[0].length).search(BAR_ANYWHERE)
      const near = p.text.slice(at, nextBar === -1 ? undefined : at + m[0].length + nextBar)
      const hint = (HINT.exec(rest) ?? HINT.exec(near))?.[1].trim() ?? ''
      out.push({
        page: p.page,
        at,
        bodyAt: lineEnd === -1 ? p.text.length : lineEnd + 1,
        number: m[4],
        sourceKey: m[1] ?? `${session} ${level} Q${m[4]}`,
        session,
        level,
        marks: null,
        topicHint: hint || null
      })
    }
  return out
}

function examStarts(pages: Page[], re: RegExp): Start[] {
  const out: Start[] = []
  for (const p of pages)
    for (const m of p.text.matchAll(re)) {
      const at = m.index ?? 0
      out.push({
        page: p.page,
        at,
        bodyAt: at + m[0].length,
        number: m[1],
        sourceKey: null,
        session: null,
        level: null,
        marks: m[2] !== undefined ? Number(m[2]) : null,
        topicHint: null
      })
    }
  return out
}

const sumParts = (text: string): number =>
  [...text.matchAll(PART_MARKS)].reduce((n, m) => n + Number(m[1]), 0)

/** Splits a pack or paper into questions. Every page from the first question on ends up in a
 * question's page range or in `unsplit`; pages before it (contents, instructions) in neither. */
export function splitByRules(pages: Page[]): { questions: RuleQuestion[]; unsplit: number[] } {
  const sorted = [...pages].sort((a, b) => a.page - b.page)
  const bars = barStarts(sorted)
  const exams = examStarts(sorted, EXAM_START)
  // A pack keeps each question's original exam heading under its bar, so bars win when present.
  const byBars = bars.length >= 3 || bars.length >= exams.length
  const starts = byBars ? bars : exams
  if (!starts.length) return { questions: [], unsplit: sorted.map((p) => p.page) }

  const textOf = new Map(sorted.map((p) => [p.page, p.text]))
  const lastPage = sorted[sorted.length - 1].page
  const isBlank = (n: number): boolean => cleanText(textOf.get(n) ?? '') === ''
  const questions: RuleQuestion[] = []
  const unsplit: number[] = []

  starts.forEach((s, i) => {
    const next = starts[i + 1]
    const stopPage = next ? next.page : lastPage
    let text = ''
    let endPage: number | null = null
    let marks = s.marks
    for (let p = s.page; p <= stopPage; p++) {
      const raw = textOf.get(p) ?? ''
      const from = p === s.page ? s.bodyAt : 0
      const to = next && p === next.page ? next.at : raw.length
      if (next && p === next.page && cleanText(raw.slice(from, to)) === '') break
      text += raw.slice(from, to) + '\n'
      // A pack question runs to the next bar: its "N marks" line can sit above the question.
      if (!byBars && marks !== null && sumParts(text) >= marks) {
        endPage = p
        break
      }
    }
    if (byBars) {
      const max = /\[Maximum mark:\s*(\d+)\]/.exec(text) ?? TOTAL_MARKS.exec(text)
      marks = max ? Number(max[1]) : null
    }
    if (endPage === null) {
      // No end marker: the question runs up to the next one.
      if (!next) endPage = lastPage
      else if (next.page === s.page) endPage = s.page
      else
        endPage =
          cleanText((textOf.get(next.page) ?? '').slice(0, next.at)) === ''
            ? next.page - 1
            : next.page
    }
    // Blank pages right after the question join it; any other page before the next question
    // is listed as not split.
    const gapEnd = next ? next.page - 1 : lastPage
    let p = endPage + 1
    while (p <= gapEnd && isBlank(p)) endPage = p++
    for (; p <= gapEnd; p++) unsplit.push(p)

    const body = cleanText(byBars ? text.replace(/^\s*\d+\s+marks?\s*$/gim, '') : text)
    const parts = sumParts(body)
    questions.push({
      number: s.number,
      sourceKey: s.sourceKey,
      session: s.session,
      level: s.level,
      marks,
      pages: [s.page, endPage],
      text: body,
      topicHint: s.topicHint,
      sure: marks !== null && (parts === 0 || parts === marks)
    })
  })
  return { questions, unsplit }
}

/** For each question, the markscheme pages that answer it (null when it is not found). Pack
 * questions are found by their key, exam questions by their number. */
export function matchSchemePages(
  qs: RuleQuestion[],
  scheme: Page[]
): Array<[number, number] | null> {
  const sorted = [...scheme].sort((a, b) => a.page - b.page)
  if (!sorted.length) return qs.map(() => null)
  const lastPage = sorted[sorted.length - 1].page
  const textOf = new Map(sorted.map((p) => [p.page, p.text]))
  const range = (starts: Start[], key: (s: Start) => string): Map<string, [number, number]> => {
    const out = new Map<string, [number, number]>()
    starts.forEach((s, i) => {
      const next = starts[i + 1]
      let end = lastPage
      if (next) {
        const before = cleanText((textOf.get(next.page) ?? '').slice(0, next.at))
        end = next.page === s.page || before !== '' ? next.page : next.page - 1
      }
      if (!out.has(key(s))) out.set(key(s), [s.page, end])
    })
    return out
  }
  const byKey = range(barStarts(sorted), matchKey)
  const byNumber = range(examStarts(sorted, EXAM_SCHEME_START), (s) => s.number)
  return qs.map((q) =>
    q.session ? (byKey.get(matchKey(q)) ?? null) : (byNumber.get(q.number) ?? null)
  )
}
