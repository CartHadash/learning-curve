/**
 * Input/output tests for code projects (12-16 design, "Tests"): run the project with some input
 * on stdin and compare what it prints with what is expected. One shape for every language.
 */

export type IoMatch = 'exact' | 'contains'

export interface IoTest {
  name: string
  /** Typed into the program, as if at the keyboard (stdin). */
  input: string
  expected: string
  match: IoMatch
}

/** The most io tests one check, or one run, carries. */
export const MAX_IO_TESTS = 10

/**
 * Output as compared: line endings unified, spaces at the ends of lines and blank lines at the
 * end dropped. A stray trailing space is never what a test is about.
 */
export function normaliseOutput(s: string): string {
  return s
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n+$/, '')
}

/** Whether the program's output passes the test. */
export function outputMatches(t: Pick<IoTest, 'expected' | 'match'>, actual: string): boolean {
  const want = normaliseOutput(t.expected)
  const got = normaliseOutput(actual)
  return t.match === 'contains' ? got.includes(want) : got === want
}

/** How long a line of output may get in a difference before it is cut. */
const SHOWN = 120
/** One line of output as a difference shows it: quoted, cut when long, or "" when absent. */
export const shownLine = (l: string | undefined): string =>
  l === undefined ? '' : JSON.stringify(l.length > SHOWN ? `${l.slice(0, SHOWN)}…` : l)

/** Where the output first parts from what was expected. */
export type OutputDifference =
  | { kind: 'line'; line: number; expected: string; got: string }
  | { kind: 'missing'; expected: string }

/**
 * The difference between what was expected and what came out: the first line that differs (each
 * side quoted, '' where that side has no such line), or, for "contains", the text that was
 * missing. Null when the output passes.
 */
export function outputDifference(
  t: Pick<IoTest, 'expected' | 'match'>,
  actual: string
): OutputDifference | null {
  if (outputMatches(t, actual)) return null
  const want = normaliseOutput(t.expected)
  if (t.match === 'contains') return { kind: 'missing', expected: shownLine(want) }
  const a = want.split('\n')
  const b = normaliseOutput(actual).split('\n')
  let i = 0
  while (a[i] === b[i]) i++
  return { kind: 'line', line: i + 1, expected: shownLine(a[i]), got: shownLine(b[i]) }
}
