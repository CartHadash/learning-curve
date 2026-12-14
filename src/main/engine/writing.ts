/**
 * The "How to write" rules every prompt that teaches shares, so the learner's preferred style is
 * changed in one file. The `?raw` suffix inlines the Markdown at build time.
 */
import writing from './prompts/writing.md?raw'

export const WRITING: string = writing.trim()

/** A prompt with the writing rules after it. */
export function withWriting(prompt: string): string {
  return `${prompt.trim()}\n\n---\n\n${WRITING}`
}
