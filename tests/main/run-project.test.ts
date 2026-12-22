/** Running a whole code project: several files, data read by relative path, io tests (12-16). */
import { createRequire } from 'node:module'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { CodeRunner } from '../../src/main/code/code-runner'
import { Toolchains, execProgram, findXcode } from '../../src/main/code/toolchains'
import { outputDifference, outputMatches } from '../../src/core/project/io-test'

const PY = '/usr/bin/python3'
const withPython = existsSync(PY) ? describe : describe.skip

const root = mkdtempSync(join(tmpdir(), 'lc-proj-real-'))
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
  python: () => ({ path: PY, own: false })
})
const runner = new CodeRunner({
  python: () => PY,
  kits,
  typescript: createRequire(import.meta.url).resolve('typescript'),
  node: process.execPath,
  tmp: root,
  timeoutMs: 5000
})

describe('io test matching', () => {
  it('exact ignores spaces at line ends and blank lines at the end', () => {
    expect(outputMatches({ expected: '1\n2', match: 'exact' }, '1  \n2\n\n')).toBe(true)
    expect(outputMatches({ expected: '1\n2', match: 'exact' }, '1\n3\n')).toBe(false)
  })

  it('contains looks for the expected text anywhere', () => {
    expect(outputMatches({ expected: 'total: 6', match: 'contains' }, 'hi\ntotal: 6\n')).toBe(true)
    expect(outputDifference({ expected: 'total: 6', match: 'contains' }, 'total: 5')).toEqual({
      kind: 'missing',
      expected: '"total: 6"'
    })
  })

  it('names the first line that differs', () => {
    expect(outputDifference({ expected: 'a\nb\nc', match: 'exact' }, 'a\nx\nc')).toEqual({
      kind: 'line',
      line: 2,
      expected: '"b"',
      got: '"x"'
    })
    expect(outputDifference({ expected: 'a\nb', match: 'exact' }, 'a')).toMatchObject({
      line: 2,
      got: ''
    })
  })
})

withPython('runProject: Python', () => {
  const files = [
    {
      path: 'main.py',
      content:
        'from report import total\nimport sys\nrows = open("data.csv").read().split()\nn = int(sys.stdin.readline() or 0)\nprint(total(rows) + n)\n'
    },
    { path: 'report.py', content: 'def total(rows):\n    return sum(int(r) for r in rows)\n' },
    { path: 'data.csv', content: '1\n2\n3\n' }
  ]

  it('two files import each other and read data.csv by relative path', async () => {
    const r = await runner.runProject({ language: 'python', files })
    expect(r).toMatchObject({ ok: true, output: '6\n' })
  })

  it('io tests: an exact pass, and a fail with the difference', async () => {
    const r = await runner.runProject({
      language: 'python',
      files,
      tests: [
        { name: 'adds the input', input: '4\n', expected: '10', match: 'exact' },
        { name: 'wrong on purpose', input: '1\n', expected: '8', match: 'exact' }
      ]
    })
    expect(r.ok).toBe(false)
    expect(r.tests![0]).toEqual({ name: 'adds the input', ok: true })
    expect(r.tests![1]).toMatchObject({ ok: false })
    expect(r.tests![1].message).toMatch(/Line 1: expected "8", got "7"/)
  })

  it('io tests compare the normal output only: a warning or a debug print to stderr does not fail them', async () => {
    const r = await runner.runProject({
      language: 'python',
      files: [
        {
          path: 'main.py',
          content:
            'import sys\nprint("checking...", file=sys.stderr)\nprint(int(input()) * 2)\nprint("done", file=sys.stderr)\n'
        }
      ],
      tests: [{ name: 'doubles', input: '21\n', expected: '42', match: 'exact' }]
    })
    expect(r.tests).toEqual([{ name: 'doubles', ok: true }])
  })

  it('stderr never counts as the answer: the right number printed only to stderr fails', async () => {
    const r = await runner.runProject({
      language: 'python',
      files: [{ path: 'main.py', content: 'import sys\nprint(42, file=sys.stderr)\n' }],
      tests: [{ name: 'prints 42', input: '', expected: '42', match: 'exact' }]
    })
    expect(r.tests![0]).toMatchObject({ ok: false })
  })

  it('a crash still names the error from stderr, and plain Run still shows both streams', async () => {
    const crash = [{ path: 'main.py', content: 'print("start")\nraise ValueError("bad row")\n' }]
    const tested = await runner.runProject({
      language: 'python',
      files: crash,
      tests: [{ name: 'runs', input: '', expected: 'start', match: 'exact' }]
    })
    expect(tested.tests![0].ok).toBe(false)
    expect(tested.tests![0].message).toContain('ValueError: bad row')
    const run = await runner.runProject({ language: 'python', files: crash })
    expect(run.output).toContain('start')
    expect(run.output).toContain('ValueError: bad row')
  })

  it('contains match', async () => {
    const r = await runner.runProject({
      language: 'python',
      files,
      tests: [{ name: 'prints the sum', input: '0\n', expected: '6', match: 'contains' }]
    })
    expect(r.tests).toEqual([{ name: 'prints the sum', ok: true }])
  })

  it('an error names his file and line, without the launcher', async () => {
    const r = await runner.runProject({
      language: 'python',
      files: [{ path: 'main.py', content: 'x = 1\nprint(y)\n' }]
    })
    expect(r.ok).toBe(false)
    expect(r.output).toMatch(/File "main.py", line 2/)
    expect(r.output).not.toMatch(/<string>/)
  })

  it('a project without its entry file says which file it needs', async () => {
    const r = await runner.runProject({
      language: 'python',
      files: [{ path: 'report.py', content: 'print(1)' }]
    })
    expect(r.ok).toBe(false)
    expect(r.output).toMatch(/main\.py/)
  })

  it('files in a subfolder are written there', async () => {
    const r = await runner.runProject({
      language: 'python',
      files: [
        { path: 'main.py', content: 'print(open("data/a.txt").read())' },
        { path: 'data/a.txt', content: 'deep' }
      ]
    })
    expect(r.output).toBe('deep\n')
  })

  it('the network is blocked inside a project run', async () => {
    const server = createServer((c) => c.end('hello'))
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
    const port = (server.address() as { port: number }).port
    const r = await runner.runProject({
      language: 'python',
      files: [
        {
          path: 'main.py',
          content: `import socket\ntry:\n    socket.create_connection(("127.0.0.1", ${port}), timeout=2)\n    print("connected")\nexcept OSError:\n    print("refused")`
        }
      ]
    })
    server.close()
    expect(r.output).toBe('refused\n')
  })
})

describe('runProject: JavaScript and TypeScript', () => {
  it('JavaScript: main.js requires a second file', async () => {
    const r = await runner.runProject({
      language: 'javascript',
      files: [
        { path: 'main.js', content: "const { twice } = require('./util')\nconsole.log(twice(21))" },
        { path: 'util.js', content: 'exports.twice = (n) => n * 2' }
      ]
    })
    expect(r).toMatchObject({ ok: true, output: '42\n' })
  })

  it('TypeScript: main.ts imports a second file and reads stdin', async () => {
    const r = await runner.runProject({
      language: 'typescript',
      files: [
        {
          path: 'main.ts',
          content:
            "import { twice } from './util'\nimport * as fs from 'fs'\nconst n = Number(fs.readFileSync(0, 'utf8'))\nconsole.log(twice(n))\n"
        },
        { path: 'util.ts', content: 'export const twice = (n: number): number => n * 2\n' },
        {
          path: 'fs.d.ts',
          content:
            "declare module 'fs' { export function readFileSync(fd: number, enc: string): string }\n"
        }
      ],
      tests: [{ name: 'doubles', input: '5', expected: '10', match: 'exact' }]
    })
    expect(r.tests).toEqual([{ name: 'doubles', ok: true }])
  }, 30_000)

  it('TypeScript: a type error stops the build and no test runs', async () => {
    const r = await runner.runProject({
      language: 'typescript',
      files: [{ path: 'main.ts', content: 'const n: number = "x"\nconsole.log(n)\n' }],
      tests: [{ name: 'any', input: '', expected: '', match: 'exact' }]
    })
    expect(r.ok).toBe(false)
    expect(r.output).toMatch(/main\.ts/)
    expect(r.tests![0]).toMatchObject({ ok: false })
  }, 30_000)
})

const xcode = (await findXcode(execProgram, existsSync)) !== null
const rust = xcode && (await kits.locate('rust')) !== null
const java = (await kits.locate('java')) !== null
const withXcode = xcode ? describe : describe.skip
const withRust = rust ? describe : describe.skip
const withJava = java ? describe : describe.skip

withXcode('runProject: C and C++', () => {
  it('C: compiles every .c file into one program', async () => {
    const r = await runner.runProject({
      language: 'c',
      files: [
        {
          path: 'main.c',
          content:
            '#include <stdio.h>\n#include "add.h"\nint main(void) { printf("%d\\n", add(2, 3)); return 0; }\n'
        },
        { path: 'add.h', content: 'int add(int a, int b);\n' },
        { path: 'add.c', content: '#include "add.h"\nint add(int a, int b) { return a + b; }\n' }
      ]
    })
    expect(r).toMatchObject({ ok: true })
    expect(r.output.trim().split('\n').at(-1)).toBe('5')
  }, 60_000)

  it('C++: reads its input for an io test', async () => {
    const r = await runner.runProject({
      language: 'cpp',
      files: [
        {
          path: 'main.cpp',
          content:
            '#include <iostream>\n#include "sq.hpp"\nint main() { int n; std::cin >> n; std::cout << sq(n) << "\\n"; }\n'
        },
        { path: 'sq.hpp', content: 'int sq(int n);\n' },
        { path: 'sq.cpp', content: '#include "sq.hpp"\nint sq(int n) { return n * n; }\n' }
      ],
      tests: [{ name: 'squares', input: '7\n', expected: '49', match: 'exact' }]
    })
    expect(r.tests).toEqual([{ name: 'squares', ok: true }])
  }, 60_000)
})

withRust('runProject: Rust', () => {
  it('main.rs with a mod file', async () => {
    const r = await runner.runProject({
      language: 'rust',
      files: [
        {
          path: 'main.rs',
          content: 'mod maths;\nfn main() {\n    println!("{}", maths::triple(3));\n}\n'
        },
        { path: 'maths.rs', content: 'pub fn triple(n: i32) -> i32 {\n    n * 3\n}\n' }
      ]
    })
    expect(r).toMatchObject({ ok: true })
    expect(r.output.trim().split('\n').at(-1)).toBe('9')
  }, 60_000)
})

withJava('runProject: Java', () => {
  it('Main.java uses a second class', async () => {
    const r = await runner.runProject({
      language: 'java',
      files: [
        {
          path: 'Main.java',
          content:
            'public class Main {\n  public static void main(String[] a) {\n    System.out.println(Greeter.hello("Ada"));\n  }\n}\n'
        },
        {
          path: 'Greeter.java',
          content:
            'public class Greeter {\n  static String hello(String n) { return "Hello, " + n; }\n}\n'
        }
      ]
    })
    expect(r).toMatchObject({ ok: true })
    expect(r.output.trim().split('\n').at(-1)).toBe('Hello, Ada')
  }, 90_000)
})

withPython('runProject: awkward programs (0.3.1)', () => {
  const quick = new CodeRunner({
    python: () => PY,
    kits,
    typescript: createRequire(import.meta.url).resolve('typescript'),
    node: process.execPath,
    tmp: root,
    timeoutMs: 700
  })

  it('Run types in the input it is given', async () => {
    const r = await runner.runProject({
      language: 'python',
      files: [{ path: 'main.py', content: 'print("Hi " + input())\n' }],
      stdin: 'Ada\n'
    })
    expect(r).toMatchObject({ ok: true, output: 'Hi Ada\n' })
  })

  it('starts at Main.py as at main.py', async () => {
    const r = await runner.runProject({
      language: 'python',
      files: [{ path: 'Main.py', content: 'print(7)\n' }]
    })
    expect(r).toMatchObject({ ok: true, output: '7\n' })
  })

  it('gives up after two tests that never end, instead of waiting for all', async () => {
    const test = (
      name: string
    ): { name: string; input: string; expected: string; match: 'exact' } => ({
      name,
      input: '',
      expected: '1',
      match: 'exact'
    })
    const r = await quick.runProject({
      language: 'python',
      files: [{ path: 'main.py', content: 'while True:\n    pass\n' }],
      tests: ['a', 'b', 'c', 'd'].map(test)
    })
    expect(r.tests!.map((t) => t.ok)).toEqual([false, false, false, false])
    expect(r.tests![2].message).toMatch(/Not finished/)
    expect(r.tests![1].message).not.toMatch(/Not finished/)
  }, 60_000)
})
