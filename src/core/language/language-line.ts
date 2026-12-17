/**
 * The one paragraph that makes Claude write in the app's language (Russian version design
 * 2026-12-03, §5). English adds nothing, so every English prompt stays byte-identical and
 * cached; Russian adds the same fixed paragraph at the end of the system prompt, so the prefix
 * stays cached from turn to turn and only a switch costs one uncached turn.
 */
import type { Language } from '../../shared/i18n'

const RUSSIAN = [
  'Language: write everything the learner reads in Russian, addressing them politely as «Вы», always capitalised (Вы, Вас, Вам, Ваш).',
  'Keep code, LaTeX, identifiers, file names and quoted source text exactly as they are.',
  'In mathematics always use a decimal point (0.5, never 0,5), and keep numbers in maths as numbers.',
  'The first time a technical term appears in a lesson, give the English term in brackets after the Russian one, e.g. «производная (derivative)», because the learner sits IB exams in English.',
  'Keep official IB subject and assessment names, paper names and IB command terms (Explain, Determine, Hence…) in English inside the Russian sentence.',
  'When you reuse an existing idea, area, tag or name, keep its wording exactly and never translate it; only new ideas, areas and names you create are written in Russian.'
].join(' ')

/**
 * For work on his existing ideas (tidy-up, naming): everything stays in the language it came
 * from, so switching the app to Russian never rewrites an English graph in Russian.
 */
const RUSSIAN_KEEP = [
  'Language: you are working on the learner’s existing ideas.',
  'Write every concept, idea text, name and area in the language of the ideas it comes from: what comes from English ideas stays English, what comes from Russian ideas stays Russian, and you never translate.',
  'Keep code, LaTeX, identifiers, file names and quoted source text exactly as they are, and in mathematics always use a decimal point.'
].join(' ')

/**
 * What a Claude job does with the language: `write` teaches and creates in it; `keep` reworks
 * his existing ideas and leaves each in its own language.
 */
export type LanguageMode = 'write' | 'keep'

/** The paragraph for `lng`: '' in English, a fixed Russian paragraph otherwise. */
export function languageLine(lng: Language, mode: LanguageMode = 'write'): string {
  if (lng !== 'ru') return ''
  return mode === 'keep' ? RUSSIAN_KEEP : RUSSIAN
}

/** A system prompt with the language paragraph at its very end (unchanged in English). */
export function withLanguage(system: string, lng: Language, mode: LanguageMode = 'write'): string {
  const line = languageLine(lng, mode)
  return line ? `${system}\n\n${line}` : system
}
