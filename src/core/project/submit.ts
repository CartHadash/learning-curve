/**
 * What the tutor reads when he submits a code project's check (12-16 design, "What the tutor
 * sees"; v0.3.0 "Tests are evidence"): the one file he changed, what his own run printed, the
 * results of the check's hidden tests and his own, and the project's outline only when it
 * changed. Files that didn't change are never sent.
 */
import { languageOf, type TestResult } from '../code/languages'
import type { Answer } from '../types'
import type { ProjectFile } from './project'

/** The most signature lines kept per file, and the longest one. */
const MAX_SIGNATURES = 12
const MAX_LINE = 120

/** The lines that name a file's main parts: functions, classes, types, per language family. */
const SIGNATURE: Record<string, RegExp> = {
  python: /^\s*(async\s+def|def|class)\s+\w+/,
  javascript:
    /^\s*(export\s+)?(default\s+)?((async\s+)?function\*?\s+\w+|class\s+\w+|(const|let)\s+\w+\s*=\s*(async\s*)?(\([^)]*\)|\w+)\s*=>)/,
  typescript:
    /^\s*(export\s+)?(default\s+)?((async\s+)?function\*?\s+\w+|class\s+\w+|interface\s+\w+|type\s+\w+\s*=|(const|let)\s+\w+\s*(:[^=]+)?=\s*(async\s*)?(\([^)]*\)|\w+)\s*=>)/,
  rust: /^\s*(pub(\([^)]*\))?\s+)?(fn|struct|enum|trait|impl|mod)\b/,
  java: /^\s*((public|private|protected|static|final|abstract)\s+)+[\w<>[\],\s]+\(|^\s*((public|private|protected|abstract|final)\s+)*(class|interface|enum|record)\s+\w+/,
  csharp:
    /^\s*((public|private|protected|internal|static|async|override|virtual|abstract|sealed)\s+)+[\w<>[\],?\s]+\(|^\s*((public|private|protected|internal|static|abstract|sealed)\s+)*(class|interface|enum|record|struct)\s+\w+/,
  c: /^(?!\s)(?!(if|for|while|switch|return|else)\b)[A-Za-z_][\w\s*]*\b\w+\s*\([^;]*\)\s*\{?\s*$|^(typedef\s+)?struct\s+\w+/,
  cpp: /^(?!\s)(?!(if|for|while|switch|return|else)\b)[A-Za-z_][\w\s*&:<>,]*\b[\w:~]+\s*\([^;]*\)\s*(const\s*)?\{?\s*$|^\s*(class|struct)\s+\w+/
}

/** Which of the language's files hold code (the rest, like data.csv, are listed by name only). */
const CODE_FILE: Record<string, RegExp> = {
  python: /\.py$/,
  javascript: /\.(js|mjs|cjs)$/,
  typescript: /\.ts$/,
  rust: /\.rs$/,
  java: /\.java$/,
  csharp: /\.cs$/,
  c: /\.[ch]$/,
  cpp: /\.(cpp|cc|cxx|hpp|hh|h)$/
}

/** One file's signature lines, trimmed and without a trailing `{` or `:`. */
function signatures(content: string, language: string): string[] {
  const re = SIGNATURE[language]
  if (!re) return []
  return content
    .split('\n')
    .filter((l) => re.test(l))
    .map((l) =>
      l
        .trim()
        .replace(/\s*[{:]\s*$/, '')
        .slice(0, MAX_LINE)
    )
    .slice(0, MAX_SIGNATURES)
}

/**
 * The project in short: each file, marked given or his, with the signatures of its main parts.
 * Small, so it can go with a turn whenever it changed.
 */
export function projectOutline(files: ProjectFile[], language: string): string {
  const code = CODE_FILE[language]
  return files
    .map((f) => {
      const head = `- ${f.path}${f.given ? ' (given)' : ''}`
      if (!code?.test(f.path)) return `${head}: ${f.content.split('\n').length} lines`
      const sig = signatures(f.content, language)
      return sig.length ? `${head}: ${sig.join('; ')}` : head
    })
    .join('\n')
}

/**
 * His project answer as lines for the tutor, in place of the plain code answer: the file he
 * changed, his last run, the tests, and the outline when it is given (it changed).
 */
export function projectAnswerLines(o: {
  answer: Answer
  file: string
  language: string
  /** The hidden tests and his own, run on what he submitted; null when there were none. */
  tests: TestResult[] | null
  /** Why the tests could not be run at all, when they couldn't. */
  testsFailed?: string | null
  /** The project's outline, only when it changed since the tutor last saw it. */
  outline: string | null
  /** The file is exactly as it was before (he submitted it unchanged). */
  unchanged?: boolean
}): string[] {
  const { answer: a, file } = o
  const lang = languageOf(o.language)
  const lines = o.unchanged
    ? [`His file ${file} (${lang.label}) is unchanged since you last saw it.`]
    : [
        `His file ${file} (${lang.label}), as he submitted it:`,
        '```' + lang.fence,
        (a.code ?? '').replace(/\n+$/, ''),
        '```'
      ]
  if (!a.run) lines.push("He didn't run the project before submitting.")
  else if (a.run.missing)
    lines.push(
      `It could not run: the ${lang.label} tools are not installed on his Mac. Read the code and judge it without output.`
    )
  else {
    const out = a.run.output.replace(/\n+$/, '') || '(nothing printed)'
    lines.push(
      a.run.timedOut
        ? 'When he ran the project, it was stopped for taking too long. It had printed:'
        : a.run.ok
          ? 'Output when he ran the project:'
          : 'The project stopped with an error when he ran it:',
      '```',
      out,
      '```'
    )
  }
  if (o.testsFailed)
    lines.push(
      `The tests could not be run on what he submitted (${o.testsFailed}). Read the code and judge it without them.`
    )
  else if (o.tests?.length) {
    const passed = o.tests.filter((t) => t.ok).length
    lines.push(
      `Tests run on what he submitted (the check's hidden ones and his own): ${passed} of ${o.tests.length} passed. They are evidence, not the grade: read the code with them in view.`
    )
    for (const t of o.tests)
      lines.push(t.ok ? `✓ ${t.name}` : `✗ ${t.name}${t.message ? `: ${t.message}` : ''}`)
  }
  if (o.outline) lines.push('The project now (its outline changed):', o.outline)
  return lines
}
