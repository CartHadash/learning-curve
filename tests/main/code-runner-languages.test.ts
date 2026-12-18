import { createRequire } from 'node:module'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { CodeRunner } from '../../src/main/code/code-runner'
import { Toolchains, execProgram, findXcode } from '../../src/main/code/toolchains'

/**
 * Runs C, C++, Rust, JavaScript and TypeScript for real with the tools on this Mac (Xcode or
 * Apple's Command Line Tools, and rustup's Rust). Each part is skipped on a Mac without them.
 */
const root = mkdtempSync(join(tmpdir(), 'lc-tc-real-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const kits = new Toolchains({
  root,
  home: homedir(),
  arch: process.arch === 'arm64' ? 'arm64' : 'x64',
  exec: execProgram,
  exists: existsSync,
  // These tests never download: a kit the Mac lacks stays missing.
  fetch: async () => {
    throw new Error('no downloads in this test')
  },
  python: () => ({ path: '/usr/bin/python3', own: false })
})
const runner = new CodeRunner({
  python: () => '/usr/bin/python3',
  kits,
  typescript: createRequire(import.meta.url).resolve('typescript'),
  // The Node.js running these tests stands in for the one the app carries.
  node: process.execPath,
  // Its own folder for runs, so other tests counting the system's run folders aren't disturbed.
  tmp: root,
  timeoutMs: 3000
})

const xcode = (await findXcode(execProgram, existsSync)) !== null
const rust = xcode && (await kits.locate('rust')) !== null
const withXcode = xcode ? describe : describe.skip
const withRust = rust ? describe : describe.skip

withXcode('C and C++ with Apple clang', () => {
  it('C: compiles and runs, maths library included', async () => {
    const r = await runner.run({
      language: 'c',
      code: '#include <stdio.h>\n#include <math.h>\nint main(void) {\n  printf("%.1f\\n", sqrt(16.0));\n  return 0;\n}\n'
    })
    expect(r).toMatchObject({ ok: true, output: '4.0\n' })
  }, 30_000)

  it('C: a compile error names his line, and nothing runs', async () => {
    const r = await runner.run({ language: 'c', code: 'int main(void) {\n  return x;\n}\n' })
    expect(r.ok).toBe(false)
    expect(r.output).toMatch(/main\.c:2:\d+: error/)
  }, 30_000)

  it('C++: the standard library and C++20', async () => {
    const r = await runner.run({
      language: 'cpp',
      code: '#include <iostream>\n#include <vector>\n#include <numeric>\nint main() {\n  std::vector<int> v{1, 2, 3};\n  std::cout << std::accumulate(v.begin(), v.end(), 0) << "\\n";\n}\n'
    })
    expect(r).toMatchObject({ ok: true, output: '6\n' })
  }, 30_000)

  it('C++: a program that never ends is stopped', async () => {
    const r = await runner.run({
      language: 'cpp',
      code: 'int main() { volatile int x = 0; for (;;) x++; }'
    })
    expect(r).toMatchObject({ ok: false, timedOut: true })
  }, 30_000)
})

withRust("Rust with the Mac's own rustc", () => {
  it('compiles and runs', async () => {
    const r = await runner.run({
      language: 'rust',
      code: 'fn main() {\n    let v: Vec<i32> = (1..=4).collect();\n    println!("{}", v.iter().sum::<i32>());\n}\n'
    })
    expect(r).toMatchObject({ ok: true, output: '10\n' })
  }, 60_000)

  it('a borrow error is shown and nothing runs', async () => {
    const r = await runner.run({
      language: 'rust',
      code: 'fn main() {\n    let s = String::from("a");\n    let t = s;\n    println!("{}", s);\n}\n'
    })
    expect(r.ok).toBe(false)
    expect(r.output).toMatch(/borrow of moved value/)
  }, 60_000)
})

describe('JavaScript and TypeScript in Node.js', () => {
  it('JavaScript runs', async () => {
    const r = await runner.run({
      language: 'javascript',
      code: 'const xs = [1, 2, 3].map((x) => x * 2)\nconsole.log(xs.join(","))\n'
    })
    expect(r).toMatchObject({ ok: true, output: '2,4,6\n' })
  })

  it('JavaScript: waits for timers, and ends as soon as the program does', async () => {
    const r = await runner.run({
      language: 'javascript',
      code: 'setTimeout(() => console.log("late"), 100)\nconsole.log("now")\n'
    })
    expect(r).toMatchObject({ ok: true, output: 'now\nlate\n' })
    expect(r.ms).toBeLessThan(2500)
  })

  it('JavaScript: process.exit gives its code', async () => {
    const r = await runner.run({
      language: 'javascript',
      code: 'console.log("bye")\nprocess.exit(3)'
    })
    expect(r).toMatchObject({ ok: false, output: 'bye\n' })
  })

  it('JavaScript: an exception is not ok', async () => {
    const r = await runner.run({ language: 'javascript', code: 'null.x' })
    expect(r.ok).toBe(false)
    expect(r.output).toMatch(/TypeError/)
  })

  it('TypeScript: type-checked, then run', async () => {
    const r = await runner.run({
      language: 'typescript',
      code: 'interface P { name: string }\nconst p: P = { name: "Ada" }\nconsole.log(`hi ${p.name}`)\n'
    })
    expect(r).toMatchObject({ ok: true, output: 'hi Ada\n' })
  }, 30_000)

  it('TypeScript: a type error stops it before it runs', async () => {
    const r = await runner.run({
      language: 'typescript',
      code: 'const n: number = "two"\nconsole.log("ran")\n'
    })
    expect(r.ok).toBe(false)
    expect(r.output).toMatch(/main\.ts\(1,7\): error TS2322/)
    expect(r.output).not.toContain('ran')
  }, 30_000)
})
