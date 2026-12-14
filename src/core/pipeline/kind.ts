/**
 * Guessing what a file is from its name and a sample of its pages: a markscheme, a question bank,
 * a past paper, or anything else. Size alone never decides.
 */
import { isSchemeName } from './pairing'
import { QUESTION_BAR } from './split-rules'
import type { FileKind } from './types'

export type KindReason = 'scheme-name' | 'question-bars' | 'contents' | 'exam-header' | 'default'

/** Question bars anywhere in the text, also when extraction ran lines together. */
const BARS = new RegExp(`(?<![A-Za-z0-9])${QUESTION_BAR.source.replace(/^\^/, '')}`, 'g')
/** Contents entries like "N1 Nov 2021 SL Q8 Exponential …", anywhere in the text. */
const CONTENTS = /(?<![A-Za-z0-9])[A-Z]{1,2}\d+ (?:May|Nov) \d{4}/g
const EXAM_HEADER = /\[Maximum mark:|Candidate session number/

const MIN_BARS = 10
const MIN_CONTENTS = 20
const MAX_PAPER_PAGES = 40

const count = (re: RegExp, text: string): number => text.match(re)?.length ?? 0

/** `sample` is the text of the first 6 pages plus 2 from the middle. */
export function guessKind(f: { name: string; pages: number; sample: string[] }): {
  kind: FileKind
  reason: KindReason
} {
  if (isSchemeName(f.name)) return { kind: 'scheme', reason: 'scheme-name' }
  const text = f.sample.join('\n')
  if (count(BARS, text) >= MIN_BARS) return { kind: 'bank', reason: 'question-bars' }
  if (count(CONTENTS, text) >= MIN_CONTENTS) return { kind: 'bank', reason: 'contents' }
  if (f.pages <= MAX_PAPER_PAGES && EXAM_HEADER.test(text))
    return { kind: 'paper', reason: 'exam-header' }
  return { kind: 'other', reason: 'default' }
}
