/**
 * The languages the code editor knows (design 2026-12-02). One registry, so adding a language later
 * is one entry here, an editor mode and a runner, and everything else follows: he must be able to
 * choose any language in the future.
 */
import type { Answer } from '../types'

export interface Language {
  id: 'python' | 'sql' | 'git'
  label: string
  /** The fence name for Markdown code blocks. */
  fence: string
  /**
   * Whether his Mac runs it when he presses Run. Git answers are terminal commands, and the app
   * never runs a shell command from an answer: the tutor reads them like an explanation instead.
   */
  runnable: boolean
}

export const LANGUAGES: Language[] = [
  { id: 'python', label: 'Python', fence: 'python', runnable: true },
  { id: 'sql', label: 'SQL', fence: 'sql', runnable: true },
  { id: 'git', label: 'Git', fence: 'sh', runnable: false }
]

/** The language ids as the tutor reads them in tool wording: "python, sql or git". */
export function languageNames(): string {
  const ids = LANGUAGES.map((l) => l.id)
  return ids.length < 2 ? ids.join('') : `${ids.slice(0, -1).join(', ')} or ${ids[ids.length - 1]}`
}

export const isLanguage = (id: unknown): id is Language['id'] => LANGUAGES.some((l) => l.id === id)

export const languageOf = (id: string | undefined): Language =>
  LANGUAGES.find((l) => l.id === id) ?? LANGUAGES[0]

/** Whether the app may run code in this language on his Mac (never Git, never an unknown id). */
export const isRunnable = (id: unknown): boolean => LANGUAGES.some((l) => l.id === id && l.runnable)

/**
 * Whether a question asks him to write, paste or fix code ("Paste your two lines of code here…").
 * Claude sometimes asks for code and a sentence in one explain check; those open the code editor
 * too. A verb and a code word in the same sentence, so "what does this code print" doesn't count.
 */
export function asksForCode(prompt: string): boolean {
  return /\b(write|paste|type|fix|finish|complete)\b[^.?!\n]{0,60}?\b(code|lines?|program|function|query|script|snippet)\b/i.test(
    prompt.replace(/`[^`]*`/g, 'x')
  )
}

/** What a code check or problem gives the editor. */
export interface CodeSpec {
  language: string
  /** Code already in the editor when the question opens. */
  starter?: string
  /** SQL only: statements that create and fill the practice tables before his query runs. */
  setup?: string
  /** Python only: hidden tests run after his code, in the same namespace (study tools §9). */
  tests?: CodeTest[]
  /** Trace checks: the variables he follows in the trace table, in column order (§10). */
  trace?: string[]
}

export interface CodeTest {
  name: string
  /** Python statements, usually asserts. */
  code: string
}

export interface TestResult {
  name: string
  ok: boolean
  /** Why it failed: the assertion's message or the error. */
  message?: string
}

/** What one run printed. `ok` is false when it stopped with an error or ran out of time. */
export interface CodeRun {
  output: string
  ok: boolean
  timedOut?: boolean
  /** With Run tests: each test's result. */
  tests?: TestResult[]
}

/** His submitted code and what it printed, as lines for the teacher. */
export function codeAnswerLines(a: Answer): string[] {
  if (a.code === undefined) return []
  const lang = languageOf(a.language)
  const code = ['```' + lang.fence, a.code.replace(/\n+$/, ''), '```']
  if (!lang.runnable)
    return [
      `His commands (${lang.label}):`,
      ...code,
      'These are terminal commands, and they were not run: read them and judge them as you would an explanation.'
    ]
  const lines = [`His code (${lang.label}):`, ...code]
  if (!a.run) lines.push("He didn't run it before submitting.")
  else {
    const out = a.run.output.replace(/\n+$/, '') || '(nothing printed)'
    lines.push(
      a.run.timedOut
        ? 'When he ran it, it was stopped for taking too long. It had printed:'
        : a.run.ok
          ? 'Output when he ran it:'
          : 'It stopped with an error when he ran it:',
      '```',
      out,
      '```'
    )
  }
  if (a.run?.tests?.length) {
    const passed = a.run.tests.filter((t) => t.ok).length
    lines.push(`Tests: ${passed} of ${a.run.tests.length} passed`)
    for (const t of a.run.tests)
      lines.push(t.ok ? `✓ ${t.name}` : `✗ ${t.name}${t.message ? `: ${t.message}` : ''}`)
  }
  return lines
}
