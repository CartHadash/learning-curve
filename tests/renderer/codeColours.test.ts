import { describe, expect, it } from 'vitest'
import { LANGUAGES, type LanguageId } from '../../src/core/code/languages'
import { colourCode } from '../../src/renderer/src/lesson/codeColours'

const SAMPLES: Record<LanguageId, string> = {
  python: 'def f(x):\n    return x + 1  # one more',
  sql: 'SELECT name FROM people WHERE age > 30;',
  git: 'git commit -m "first"',
  c: '#include <stdio.h>\nint main(void) { return 0; }',
  cpp: 'int main() { auto x = 1; return x; }',
  csharp: 'public class A { static void Main() { var s = "hi"; } }',
  java: 'public class Main { static int n = 2; }',
  javascript: 'const xs = [1, 2].map((x) => x * 2)',
  typescript: 'interface P { name: string }\nconst p: P = { name: "Ada" }',
  rust: 'fn main() { let v = vec![1, 2]; }'
}

describe('colouring code blocks in lesson text', () => {
  for (const l of LANGUAGES)
    it(`${l.label}: keeps the code exactly and marks its tokens`, () => {
      const pieces = colourCode(SAMPLES[l.id], l.id)
      expect(pieces.map((p) => p.text).join('')).toBe(SAMPLES[l.id])
      expect(pieces.some((p) => /tok-(keyword|string|number)/.test(p.classes))).toBe(true)
    })
})
