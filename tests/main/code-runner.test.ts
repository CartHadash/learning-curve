import { existsSync, readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'
import { CodeRunner, findPython, withoutRunDir } from '../../src/main/code/code-runner'

// Runs real code with the Mac's own Python; skipped on a computer without one.
const PY = '/usr/bin/python3'
const real = existsSync(PY) ? describe : describe.skip

real('CodeRunner: Python', () => {
  const runner = new CodeRunner({ python: () => PY, timeoutMs: 3000 })

  it('runs his code and returns what it printed', async () => {
    const r = await runner.run({ language: 'python', code: 'print(2 + 2)' })
    expect(r).toMatchObject({ output: '4\n', ok: true, timedOut: false })
  })

  it('an exception is not ok and ends with its message, naming his line', async () => {
    const r = await runner.run({ language: 'python', code: 'x = 1\nprint(y)' })
    expect(r.ok).toBe(false)
    expect(r.output).toMatch(/line 2/)
    expect(r.output.trim().split('\n').at(-1)).toMatch(/NameError: name 'y' is not defined/)
  })

  it('stops code that never ends', async () => {
    const quick = new CodeRunner({ python: () => PY, timeoutMs: 500 })
    const r = await quick.run({ language: 'python', code: 'while True:\n    pass' })
    expect(r).toMatchObject({ ok: false, timedOut: true })
  })

  it('cuts endless printing short', async () => {
    const small = new CodeRunner({ python: () => PY, timeoutMs: 3000, maxBytes: 2000 })
    const r = await small.run({ language: 'python', code: 'while True:\n    print("spam")' })
    expect(r.ok).toBe(false)
    expect(r.output.length).toBeLessThan(2200)
    expect(r.output).toMatch(/cut short/)
  })

  it('input() has nobody to type, and says so instead of hanging', async () => {
    const r = await runner.run({ language: 'python', code: 'name = input()' })
    expect(r.ok).toBe(false)
    expect(r.output).toMatch(/EOFError/)
  })

  it('leaves no files behind', async () => {
    const before = readdirSync(tmpdir()).filter((n) => n.startsWith('lc-run-')).length
    await runner.run({ language: 'python', code: 'open("notes.txt", "w").write("hi")' })
    expect(readdirSync(tmpdir()).filter((n) => n.startsWith('lc-run-')).length).toBe(before)
  })
})

real('CodeRunner: the review fixes', () => {
  it('prints come out in order, before an error and before being stopped', async () => {
    const runner = new CodeRunner({ python: () => PY, timeoutMs: 800 })
    const err = await runner.run({ language: 'python', code: 'print("first")\n1/0' })
    expect(err.output.indexOf('first')).toBeLessThan(err.output.indexOf('Traceback'))
    const stopped = await runner.run({
      language: 'python',
      code: 'print("start")\nwhile True:\n    pass'
    })
    expect(stopped.timedOut).toBe(true)
    expect(stopped.output).toContain('start')
  })

  it('leaves nothing running behind, even a child process it started', async () => {
    const runner = new CodeRunner({ python: () => PY, timeoutMs: 3000 })
    await runner.run({
      language: 'python',
      code: 'import subprocess\nsubprocess.Popen(["sleep", "637"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)\nprint("ok")'
    })
    await new Promise((r) => setTimeout(r, 200))
    expect(spawnSync('pgrep', ['-f', 'sleep 637']).status).not.toBe(0)
  })

  it('finishes even when a child escapes into its own session holding the output', async () => {
    const runner = new CodeRunner({ python: () => PY, timeoutMs: 800 })
    const started = Date.now()
    const r = await runner.run({
      language: 'python',
      code: 'import subprocess\nsubprocess.Popen(["sleep", "638"], start_new_session=True)\nwhile True:\n    pass'
    })
    expect(Date.now() - started).toBeLessThan(4000)
    expect(r.ok).toBe(false)
    spawnSync('pkill', ['-f', 'sleep 638'])
  })

  it('stopAll ends a run that is still going (the app is quitting)', async () => {
    const runner = new CodeRunner({ python: () => PY, timeoutMs: 20_000 })
    const pending = runner.run({ language: 'python', code: 'while True:\n    pass' })
    await new Promise((r) => setTimeout(r, 300))
    runner.stopAll()
    const r = await pending
    expect(r.ok).toBe(false)
  })

  it('SQL cannot reach any other database file', async () => {
    const runner = new CodeRunner({ python: () => PY, timeoutMs: 3000 })
    const attach = await runner.run({
      language: 'sql',
      setup: 'CREATE TABLE t (a INT);',
      code: "ATTACH DATABASE '/tmp/lc-other.db' AS other"
    })
    expect(attach.ok).toBe(false)
    expect(attach.output).toMatch(/not authorized/)
    const viaSetup = await runner.run({
      language: 'sql',
      setup: "ATTACH DATABASE '/tmp/lc-other.db' AS other;",
      code: 'SELECT 1'
    })
    expect(viaSetup.ok).toBe(false)
    const vacuum = await runner.run({
      language: 'sql',
      setup: 'CREATE TABLE t (a INT);',
      code: "VACUUM INTO '/tmp/lc-copy.db'"
    })
    expect(vacuum.ok).toBe(false)
    expect(existsSync('/tmp/lc-copy.db')).toBe(false)
  })
})

real('CodeRunner: SQL', () => {
  const runner = new CodeRunner({ python: () => PY, timeoutMs: 3000 })
  const setup = `CREATE TABLE city (name TEXT, price INT);
    INSERT INTO city VALUES ('Rome', 10), ('Oslo', 30), ('Rome', 20);`

  it('runs his query on the practice database and prints a table', async () => {
    const r = await runner.run({
      language: 'sql',
      setup,
      code: 'SELECT name, AVG(price) AS mean FROM city GROUP BY name ORDER BY name'
    })
    expect(r.ok).toBe(true)
    expect(r.output).toMatch(/name\s+\|\s+mean/)
    expect(r.output).toMatch(/Oslo\s+\|\s+30/)
    expect(r.output).toMatch(/Rome\s+\|\s+15/)
    expect(r.output).toMatch(/\(2 rows\)/)
  })

  it('a typo gives SQLite’s own message, not a Python traceback', async () => {
    const r = await runner.run({ language: 'sql', setup, code: 'SELEC * FROM city' })
    expect(r.ok).toBe(false)
    expect(r.output).toMatch(/near "SELEC": syntax error/)
    expect(r.output).not.toMatch(/Traceback/)
  })

  it('several statements run in order, and changes are counted', async () => {
    const r = await runner.run({
      language: 'sql',
      setup,
      code: "UPDATE city SET price = 0 WHERE name = 'Rome';\nSELECT COUNT(*) AS n FROM city WHERE price = 0;"
    })
    expect(r.output).toMatch(/2 rows changed/)
    expect(r.output).toMatch(/\bn\b[\s\S]*\b2\b/)
  })
})

describe('findPython', () => {
  it("prefers Learning Curve's own environment, then his python3, then the Mac's", () => {
    const has =
      (...paths: string[]) =>
      (p: string) =>
        paths.includes(p)
    expect(findPython('/data', '/Users/him', has('/data/python/bin/python', PY))).toBe(
      '/data/python/bin/python'
    )
    expect(findPython('/data', '/Users/him', has('/Users/him/.local/bin/python3', PY))).toBe(
      '/Users/him/.local/bin/python3'
    )
    expect(findPython('/data', '/Users/him', has(PY))).toBe(PY)
  })
})

real('CodeRunner: tests', () => {
  const runner = new CodeRunner({ python: () => PY, timeoutMs: 3000 })

  it('runs his code, then each test in the same namespace, and reports each one', async () => {
    const r = await runner.run({
      language: 'python',
      code: 'def mean(xs):\n    return sum(xs) / len(xs)\nprint("loaded")',
      tests: [
        { name: 'mean of 1..3', code: 'assert mean([1, 2, 3]) == 2' },
        { name: 'empty list', code: 'assert mean([]) == 0, "an empty list should give 0"' },
        { name: 'is wrong', code: 'assert mean([2]) == 3' }
      ]
    })
    expect(r.output).toContain('loaded')
    expect(r.tests).toEqual([
      { name: 'mean of 1..3', ok: true },
      { name: 'empty list', ok: false, message: 'ZeroDivisionError: division by zero' },
      { name: 'is wrong', ok: false, message: 'AssertionError' }
    ])
    expect(r.ok).toBe(false)
  })

  it('when his code itself fails, no test runs and the error is shown', async () => {
    const r = await runner.run({
      language: 'python',
      code: 'print(undefined_name)',
      tests: [{ name: 't', code: 'assert True' }]
    })
    expect(r.ok).toBe(false)
    expect(r.output).toMatch(/NameError/)
    expect(r.tests).toEqual([
      { name: 't', ok: false, message: 'Not run: your code stopped with an error first.' }
    ])
  })
})

real('CodeRunner: trace tables', () => {
  const runner = new CodeRunner({ python: () => PY, timeoutMs: 3000 })

  it('records a row each time a followed variable changes or something is printed', async () => {
    const r = await runner.run({
      language: 'python',
      code: 'total = 0\nfor i in range(1, 4):\n    total += i\nprint(total)',
      trace: ['i', 'total']
    })
    expect(r.trace).toEqual({
      variables: ['i', 'total'],
      rows: [
        { values: ['', '0'], output: '' },
        { values: ['1', '0'], output: '' },
        { values: ['1', '1'], output: '' },
        { values: ['2', '1'], output: '' },
        { values: ['2', '3'], output: '' },
        { values: ['3', '3'], output: '' },
        { values: ['3', '6'], output: '' },
        { values: ['3', '6'], output: '6' }
      ]
    })
  })

  it('follows variables inside a function, and stops code that never ends', async () => {
    const r = await runner.run({
      language: 'python',
      code: 'def f(n):\n    k = n * 2\n    return k\nprint(f(5))',
      trace: ['k']
    })
    expect(r.trace!.rows).toEqual([
      { values: ['10'], output: '' },
      { values: ['10'], output: '10' }
    ])
    const quick = new CodeRunner({ python: () => PY, timeoutMs: 800 })
    const endless = await quick.run({
      language: 'python',
      code: 'x = 0\nwhile True:\n    x += 1',
      trace: ['x']
    })
    expect(endless.timedOut || endless.trace?.truncated).toBe(true)
  })
})

real('CodeRunner: trace limit (review)', () => {
  it('his own try/except cannot swallow the row limit, and the stream acts like a real one', async () => {
    const runner = new CodeRunner({ python: () => PY, timeoutMs: 5000 })
    const r = await runner.run({
      language: 'python',
      code: 'x = 0\nwhile True:\n    try:\n        x += 1\n    except Exception:\n        pass',
      trace: ['x']
    })
    expect(r.timedOut).toBe(false)
    expect(r.trace?.truncated).toBe(true)
    const enc = await runner.run({
      language: 'python',
      code: 'import sys\nprint(sys.stdout.encoding)',
      trace: ['sys']
    })
    expect(enc.trace?.error).toBeUndefined()
    expect(enc.output.toLowerCase()).toContain('utf')
  })
})

describe('CodeRunner: Git', () => {
  it('never runs terminal commands from a Git answer', async () => {
    const runner = new CodeRunner({
      python: () => {
        throw new Error('nothing should start')
      }
    })
    const r = await runner.run({ language: 'git', code: 'git status' })
    expect(r.ok).toBe(false)
    expect(r.ms).toBe(0)
  })
})

describe('withoutRunDir', () => {
  it("takes the run's folder out of a .NET error, in both of macOS's spellings", () => {
    const dir = '/var/folders/rk/T/lc-run-abc'
    const out = `/private${dir}/main.cs(1,9): error CS0029: Cannot convert\n${dir}/main.cs(2,1): warning\n`
    expect(withoutRunDir(out, [dir, `/private${dir}`])).toBe(
      'main.cs(1,9): error CS0029: Cannot convert\nmain.cs(2,1): warning\n'
    )
  })

  it('leaves other paths alone', () => {
    expect(withoutRunDir('/usr/lib/x: no\n', ['/tmp/lc-run-1'])).toBe('/usr/lib/x: no\n')
  })
})
