/**
 * Claude writes in the app's language (Russian version design 2026-12-03, §5). Every Claude call
 * goes through this one backend, which adds the language paragraph to the end of the system
 * prompt, so no caller can forget it. The language is read at each call, so a switch applies from
 * the next one.
 */
import { withLanguage } from '../../core/language/language-line'
import type { JobKind } from '../../core/processes/claude-processes'
import type { Language } from '../../shared/i18n'
import type { ModelBackend } from './model-backend'

/** Exam papers are written and split in English, as IB exams are, whatever the app's language;
 * topic labels are bare codes, so their requests need no language either; a slide read from its
 * picture stays in the slide's own language. */
const ENGLISH_ONLY: ReadonlySet<JobKind> = new Set<JobKind>([
  'paper-write',
  'paper-import',
  'file-label',
  // A slide read from its picture is written down in the slide's own language (its prompt says so).
  'file-read'
])

/** Tidy-up and naming rework his existing ideas: each keeps the language it was written in. */
const KEEPING: ReadonlySet<JobKind> = new Set<JobKind>(['tidy', 'name'])

/** `backend`, with each request's system prompt ending in the language paragraph. */
export function inLanguage(backend: ModelBackend, language: () => Language): ModelBackend {
  return {
    runTurn(req) {
      if (ENGLISH_ONLY.has(req.job.kind)) return backend.runTurn(req)
      const mode = KEEPING.has(req.job.kind) ? 'keep' : 'write'
      const systemPrompt = withLanguage(req.systemPrompt, language(), mode)
      return backend.runTurn(systemPrompt === req.systemPrompt ? req : { ...req, systemPrompt })
    }
  }
}
