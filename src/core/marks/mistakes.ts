/**
 * The fixed set of reasons marks are lost (spec §5.4). The marker names one per part where marks
 * were lost, he can change it before confirming, and the confirmed ones make his mistake journal.
 * Each one's label is in the dictionaries under `papers.mistakes.<id>`.
 */
import { tEn, type TFunction } from '../../shared/i18n'

export const MISTAKE_PATTERNS = [
  { id: 'sign' },
  { id: 'arithmetic' },
  { id: 'unfinished' },
  { id: 'hence' },
  { id: 'rounding' },
  { id: 'format' },
  { id: 'gdc' },
  { id: 'method' },
  { id: 'concept' },
  { id: 'working' },
  { id: 'misread' },
  { id: 'time' },
  { id: 'other' }
] as const

export type MistakePattern = (typeof MISTAKE_PATTERNS)[number]['id']

export const PATTERN_IDS = MISTAKE_PATTERNS.map((p) => p.id) as [
  MistakePattern,
  ...MistakePattern[]
]

export const isPattern = (v: unknown): v is MistakePattern =>
  typeof v === 'string' && (PATTERN_IDS as string[]).includes(v)

/** A pattern's label in `t`'s language (English by default); an unknown id is shown as it is. */
export const patternLabel = (id: string, t: TFunction = tEn): string =>
  isPattern(id) ? t(`papers.mistakes.${id}`) : id
