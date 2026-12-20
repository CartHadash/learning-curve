/**
 * The languages the code editor knows (design 2026-12-02). One registry, so adding a language later
 * is one entry here, an editor mode and a runner, and everything else follows: he must be able to
 * choose any language in the future.
 */
import type { Answer } from '../types'
import type { IoTest } from '../project/io-test'

/**
 * Where a language's tools come from (code languages design 2026-12-15):
 * - python: Learning Curve's own Python environment or the Mac's python3 (SQL runs through it);
 * - node: the app's own Node.js (JavaScript, and TypeScript after its type check); nothing to install;
 * - xcode: clang from Xcode or Apple's Command Line Tools, installed by Apple's own window;
 * - rust, java, dotnet: the Mac's own if it has a suitable one, else the app's own download.
 */
export type KitId = 'python' | 'node' | 'xcode' | 'rust' | 'java' | 'dotnet'

export type LanguageId =
  'python' | 'sql' | 'git' | 'c' | 'cpp' | 'csharp' | 'java' | 'javascript' | 'typescript' | 'rust'

export interface Language {
  id: LanguageId
  label: string
  /** The fence name for Markdown code blocks. */
  fence: string
  /** Other fence names the tutor may write for it (```js, ```c++…), lower case. */
  aliases: string[]
  /**
   * Whether his Mac runs it when he presses Run. Git answers are terminal commands, and the app
   * never runs a shell command from an answer: the tutor reads them like an explanation instead.
   */
  runnable: boolean
  /** The tools that run it (none for Git). */
  kit: KitId | null
  /** Words in a lesson goal that say the lesson teaches this language (the auto-select guess). */
  goalWords: RegExp[]
}

export const LANGUAGES: Language[] = [
  {
    id: 'python',
    label: 'Python',
    fence: 'python',
    aliases: ['py', 'python3'],
    runnable: true,
    kit: 'python',
    goalWords: [/\bpython\b/i, /\bpandas\b/i, /\bnumpy\b/i, /(?<!\p{L})(питон|пайтон)/iu]
  },
  {
    id: 'sql',
    label: 'SQL',
    fence: 'sql',
    aliases: ['sqlite', 'mysql', 'postgresql', 'postgres'],
    runnable: true,
    kit: 'python',
    goalWords: [/\b(sql|sqlite|mysql|postgres(ql)?)\b/i]
  },
  {
    id: 'git',
    label: 'Git',
    fence: 'sh',
    aliases: ['bash', 'shell', 'zsh', 'console', 'git'],
    runnable: false,
    kit: null,
    goalWords: [/\bgit(hub)?\b/i]
  },
  {
    id: 'c',
    label: 'C',
    fence: 'c',
    aliases: ['h'],
    runnable: true,
    kit: 'xcode',
    // A bare "C" is too often a grade, a part or a vitamin: it counts only beside a code word.
    goalWords: [
      /\b(in|learn|learning|using|with|write|writing|program|programming)\s+C(?![\w+#])/,
      /(?<![\w+#])C\s+(programming|language|code|pointers?|arrays?|structs?)\b/i,
      /(?<!\p{L})(язык[аеу]?|на)\s+(C|Си)(?![\p{L}+#])/u,
      /(?<!\p{L})Си(?![\p{L}+#])/u
    ]
  },
  {
    id: 'cpp',
    label: 'C++',
    fence: 'cpp',
    aliases: ['c++', 'cxx', 'cc', 'hpp'],
    runnable: true,
    kit: 'xcode',
    goalWords: [/(?<![\w+#])c\+\+/i, /\bcpp\b/i, /(?<!\p{L})си\s*\+\+/iu]
  },
  {
    id: 'csharp',
    label: 'C#',
    fence: 'csharp',
    aliases: ['cs', 'c#', 'dotnet'],
    runnable: true,
    kit: 'dotnet',
    goalWords: [/(?<![\w+#])c#/i, /\bc[\s-]?sharp\b/i, /\.net\b/i, /(?<!\p{L})си\s*шарп/iu]
  },
  {
    id: 'java',
    label: 'Java',
    fence: 'java',
    aliases: [],
    runnable: true,
    kit: 'java',
    goalWords: [/\bjava\b(?!\s*script)/i, /(?<!\p{L})джав[аеуы](?!\s*скрипт)(?!\p{L})/iu]
  },
  {
    id: 'javascript',
    label: 'JavaScript',
    fence: 'javascript',
    aliases: ['js', 'jsx', 'mjs', 'cjs', 'node'],
    runnable: true,
    kit: 'node',
    goalWords: [/\bjava\s*script\b/i, /\bnode(\.?js)?\b/i, /\bjs\b/i, /джаваскрипт/iu]
  },
  {
    id: 'typescript',
    label: 'TypeScript',
    fence: 'typescript',
    aliases: ['ts', 'tsx', 'mts'],
    runnable: true,
    kit: 'node',
    goalWords: [/\btype\s*script\b/i, /тайпскрипт/iu]
  },
  {
    id: 'rust',
    label: 'Rust',
    fence: 'rust',
    aliases: ['rs'],
    runnable: true,
    kit: 'rust',
    // Lower-case "rust" is what iron does: only the capitalised name or a code word counts.
    goalWords: [/\bRust\b/, /\brust\s+(programming|language|code)\b/i, /\brustlang\b/i]
  }
]

/** The language ids as the tutor reads them in tool wording: "python, sql, git… or rust". */
export function languageNames(): string {
  const ids = LANGUAGES.map((l) => l.id)
  return ids.length < 2 ? ids.join('') : `${ids.slice(0, -1).join(', ')} or ${ids[ids.length - 1]}`
}

export const isLanguage = (id: unknown): id is LanguageId => LANGUAGES.some((l) => l.id === id)

export const languageOf = (id: string | undefined): Language =>
  LANGUAGES.find((l) => l.id === id) ?? LANGUAGES[0]

/** Whether the app may run code in this language on his Mac (never Git, never an unknown id). */
export const isRunnable = (id: unknown): boolean => LANGUAGES.some((l) => l.id === id && l.runnable)

/** The language a Markdown fence names (```cpp, ```js, ```c#…), or null for any other fence. */
export function languageOfFence(fence: string | undefined): Language | null {
  const f = (fence ?? '').trim().toLowerCase()
  if (!f) return null
  return LANGUAGES.find((l) => l.fence === f || l.id === f || l.aliases.includes(f)) ?? null
}

/** Words that mean the goal is about iron rusting, not the Rust language. */
const RUSTING = /\b(iron|oxid|corro|redox)|желез|ржав|окисл|корроз/iu

/**
 * The language a lesson goal's own words name, or null (the auto-select guess, used when the
 * tutor's plan names none). The language named first wins: "SQL from Python" is a SQL lesson.
 */
export function guessLanguage(goal: string): LanguageId | null {
  let best: { id: LanguageId; at: number } | null = null
  for (const l of LANGUAGES) {
    if (l.id === 'rust' && RUSTING.test(goal)) continue
    for (const w of l.goalWords) {
      const m = w.exec(goal)
      if (!m) continue
      if (!best || m.index < best.at) best = { id: l.id, at: m.index }
    }
  }
  return best?.id ?? null
}

/**
 * The language every code box in a lesson opens in: the one its plan named, else the one its
 * goal's words name, else none (the box then opens in Python, as before).
 */
export function lessonLanguage(s: {
  codeLanguage?: string | null
  goal: string
}): LanguageId | null {
  return isLanguage(s.codeLanguage) ? s.codeLanguage : guessLanguage(s.goal)
}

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
  /** Code projects: the project file this check opens; his answer is that file (v0.3.0). */
  file?: string
  /** Code projects: hidden io tests run against the whole project (named as the tool names them). */
  io_tests?: IoTest[]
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
  /**
   * The language's tools are missing on his Mac and could not be installed, so nothing ran; the
   * output is the one plain line he saw about it.
   */
  missing?: boolean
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
  else if (a.run.missing)
    lines.push(
      `It could not run: the ${lang.label} tools are not installed on his Mac. Read the code and judge it without output.`
    )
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
