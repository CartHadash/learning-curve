/**
 * The guard against hard-coded text (Russian version design 2026-12-03, §9): every word a screen
 * shows goes through the dictionaries, so the Russian app has no English left on it. It reads
 * each `.tsx` file with TypeScript's own parser and fails on
 *   - JSX text containing a letter (text between tags, outside `{…}`), and
 *   - a literal `aria-label`, `title`, `placeholder`, `alt` or `label` attribute with a letter,
 * except for the allow-list below and text inside `<code>`, `<kbd>` and `<pre>`.
 *
 * `literal-text-pending.json` lists the files not moved yet. They are skipped, and a listed file
 * that is already clean fails the test, so the list only ever shrinks.
 *
 * The scan can't see words that come from `src/core` as data. These are moved to dictionary
 * keys and read with `t()` where they are shown (Russian version plan, Task 4):
 *   - `MODELS`, `EFFORTS` (lesson-options.ts): label and note
 *   - `LESSON_SIZES` (lesson-size.ts): label
 *   - the mistake patterns (marks/mistakes.ts, `patternLabel`): label
 *   - `signInMessage` (sign-in.ts), `weeklyLabel` (usage.ts), `countdownLabel` (today/countdown.ts),
 *     `whenLabel` (today/deadlines.ts): sentences built for the screen
 * Code languages (`Python`, `SQL`) stay as they are in every language.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ROOT, SRC, literalTexts, tsxFiles } from './literal-text'
import pending from './literal-text-pending.json'

const files = tsxFiles(SRC).map((f) => relative(ROOT, f))
const pendingSet = new Set(pending as string[])

describe('no hard-coded text on screen', () => {
  it('lists only files that exist', () => {
    for (const f of pendingSet) expect(files, f).toContain(f)
  })

  it('every screen file outside the pending list takes its text from the dictionaries', () => {
    const offenders = files
      .filter((f) => !pendingSet.has(f))
      .map((f) => ({ f, texts: literalTexts(join(ROOT, f)) }))
      .filter((x) => x.texts.length > 0)
      .map((x) => `${x.f}\n  ${x.texts.slice(0, 5).join('\n  ')}`)
    expect(offenders, offenders.join('\n')).toEqual([])
  })

  it('no stylesheet writes words with `content:` (they would stay English in Russian)', () => {
    const css = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory()
          ? css(join(dir, e.name))
          : e.name.endsWith('.css')
            ? [join(dir, e.name)]
            : []
      )
    const words = css(SRC).flatMap((f) =>
      [...readFileSync(f, 'utf8').matchAll(/content:\s*(['"])([^'"]*\p{L}[^'"]*)\1/gu)].map(
        (m) => `${relative(ROOT, f)}: ${m[2]}`
      )
    )
    expect(words).toEqual([])
  })

  it('the pending list only shrinks: a listed file that is already clean must leave it', () => {
    const clean = [...pendingSet].filter((f) => literalTexts(join(ROOT, f)).length === 0)
    expect(clean, 'remove these from literal-text-pending.json').toEqual([])
  })
})
