/**
 * Runs the code he writes in a code check, when he presses Run (design 2026-12-02). Claude never
 * runs anything: only his button reaches this.
 *
 * For now it uses Python on his Mac. Each run is its own process (`python -I`, which ignores his
 * environment variables and user packages), in a new empty folder that is deleted afterwards,
 * with no keyboard input, stopped after a few seconds, and with its output cut short past a limit.
 * SQL runs on a fresh in-memory SQLite database through Python's built-in sqlite3.
 *
 * When Learning Curve is used by other people this must work without their own Python: a bundled
 * or sandboxed runtime replaces `python` behind this same class (recorded in the design).
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CodeRun, CodeTest, TestResult } from '../../core/code/languages'
import type { TraceTable } from '../../core/code/trace'
import { tMain } from '../language/i18n'

export interface RunRequest {
  language: string
  code: string
  setup?: string
  /** Python: run these after his code and report each (Run tests). */
  tests?: CodeTest[]
  /** Python: record the real trace table of these variables (study tools design §10). */
  trace?: string[]
}

export interface RunResult extends CodeRun {
  timedOut: boolean
  ms: number
  trace?: TraceTable
}

/**
 * Which Python runs his code: Learning Curve's own environment (with numpy and pandas), then the
 * python3 he installed for his Mac, then the one macOS comes with.
 */
export function findPython(
  userData: string,
  home: string,
  exists: (path: string) => boolean
): string {
  const candidates = [
    join(userData, 'python', 'bin', 'python'),
    join(home, '.local', 'bin', 'python3'),
    '/opt/homebrew/bin/python3',
    '/usr/bin/python3'
  ]
  return candidates.find(exists) ?? '/usr/bin/python3'
}

/**
 * Runs his code, then each hidden test in the same namespace (study tools design §9). Results go to
 * a file rather than to the output, so nothing he prints can be mistaken for them, and a cut-short
 * output can't lose them.
 */
const TESTS_RUNNER = String.raw`
import json, traceback

with open("main.py", encoding="utf-8") as f:
    source = f.read()
with open("tests.json", encoding="utf-8") as f:
    tests = json.load(f)

ns = {"__name__": "__main__"}
results = []
try:
    exec(compile(source, "main.py", "exec"), ns)
    failed_first = False
except BaseException:
    traceback.print_exc(limit=-3)
    failed_first = True

for t in tests:
    if failed_first:
        results.append({"name": t["name"], "ok": False, "not_run": True})
        continue
    try:
        exec(compile(t["code"], "test", "exec"), ns)
        results.append({"name": t["name"], "ok": True})
    except AssertionError as e:
        results.append({"name": t["name"], "ok": False, "message": str(e) or "AssertionError"})
    except BaseException as e:
        results.append({"name": t["name"], "ok": False, "message": type(e).__name__ + ": " + str(e)})

with open("results.json", "w", encoding="utf-8") as f:
    json.dump(results, f)
`

/**
 * Records the real trace table (study tools design §10): a row each time a followed variable
 * changes or something is printed, reading the variables in his code's own frames. Stops the
 * program at 300 rows, so an endless loop ends quickly. Results go to a file.
 */
const TRACE_RUNNER = String.raw`
import json, os, sys

with open("main.py", encoding="utf-8") as f:
    source = f.read()
with open("trace.json", encoding="utf-8") as f:
    names = json.load(f)

LIMIT = 300
rows = []
state = dict((n, "") for n in names)
printed = []
real_stdout = sys.stdout

def save(error=None, truncated=False):
    result = {"variables": names, "rows": rows}
    if error:
        result["error"] = error
    if truncated:
        result["truncated"] = True
    with open("trace_result.json", "w", encoding="utf-8") as f:
        json.dump(result, f)

def show(v):
    try:
        r = repr(v)
    except Exception:
        r = "?"
    return r if len(r) <= 60 else r[:57] + "..."

def note(frame):
    cur = {}
    for n in names:
        if n in frame.f_locals:
            cur[n] = show(frame.f_locals[n])
        elif n in frame.f_globals:
            cur[n] = show(frame.f_globals[n])
        else:
            cur[n] = state[n]
    out = "".join(printed)
    if cur != state or out:
        state.update(cur)
        rows.append({"values": [state[n] for n in names], "output": out.rstrip("\n")})
        del printed[:]
        if len(rows) >= LIMIT:
            # Stop here and now: an exception could be caught by his own try/except.
            sys.settrace(None)
            save(truncated=True)
            real_stdout.flush()
            os._exit(0)

def tracer(frame, event, arg):
    if frame.f_code.co_filename != "main.py":
        return None
    if event in ("line", "return"):
        note(frame)
    return tracer

class Tee(object):
    def write(self, s):
        printed.append(s)
        return real_stdout.write(s)
    def flush(self):
        real_stdout.flush()
    def __getattr__(self, name):
        return getattr(real_stdout, name)

error = None
sys.stdout = Tee()
sys.settrace(tracer)
try:
    exec(compile(source, "main.py", "exec"), {"__name__": "__main__"})
except BaseException as e:
    error = type(e).__name__ + ": " + str(e)
finally:
    sys.settrace(None)
    sys.stdout = real_stdout

save(error)
if error:
    sys.stderr.write(error + "\n")
    sys.exit(1)
`

/**
 * Runs his SQL on a practice database and prints each result as a small table. The one sentence
 * of its own he reads (the setup failed) comes from messages.json, in the app's language.
 */
const SQL_RUNNER = String.raw`
import json, sqlite3, sys

with open("messages.json", encoding="utf-8") as f:
    messages = json.load(f)

def table(cur):
    cols = [d[0] for d in cur.description]
    rows = [["NULL" if v is None else str(v) for v in r] for r in cur.fetchall()]
    widths = [max([len(c)] + [len(r[i]) for r in rows]) for i, c in enumerate(cols)]
    line = lambda vals: " | ".join(v.ljust(w) for v, w in zip(vals, widths)).rstrip()
    print(line(cols))
    print("-+-".join("-" * w for w in widths))
    for r in rows:
        print(line(r))
    print("(%d row%s)" % (len(rows), "" if len(rows) == 1 else "s"))

con = sqlite3.connect(":memory:")

# Only this practice database: no ATTACH or DETACH of any file on his Mac.
def guard(action, a1, a2, db, source):
    if action in (sqlite3.SQLITE_ATTACH, sqlite3.SQLITE_DETACH):
        return sqlite3.SQLITE_DENY
    return sqlite3.SQLITE_OK
con.set_authorizer(guard)

def no_vacuum_into(sql):
    import re
    if re.search(r"\bVACUUM\b[\s\S]*\bINTO\b", sql, re.I):
        raise sqlite3.DatabaseError("not authorized: VACUUM INTO writes a file")

try:
    setup = open("setup.sql", encoding="utf-8").read()
    no_vacuum_into(setup)
    con.executescript(setup)
except sqlite3.Error as e:
    print(messages["setup_failed"].replace("{error}", str(e)))
    sys.exit(2)

statements, buf = [], ""
for ch in open("query.sql", encoding="utf-8").read():
    buf += ch
    if ch == ";" and sqlite3.complete_statement(buf):
        statements.append(buf.strip())
        buf = ""
if buf.strip():
    statements.append(buf.strip())

for i, s in enumerate(statements):
    if i:
        print()
    try:
        no_vacuum_into(s)
        cur = con.execute(s)
    except sqlite3.Error as e:
        print("Error: %s" % e)
        sys.exit(1)
    if cur.description:
        table(cur)
    elif cur.rowcount >= 0:
        print("%d row%s changed" % (cur.rowcount, "" if cur.rowcount == 1 else "s"))
    else:
        print("Done.")
`

export class CodeRunner {
  private readonly timeoutMs: number
  private readonly maxBytes: number
  /** Stops for the runs still going (the app calls stopAll when it quits). */
  private readonly live = new Set<() => void>()

  constructor(
    private readonly opts: { python: () => string; timeoutMs?: number; maxBytes?: number }
  ) {
    this.timeoutMs = opts.timeoutMs ?? 10_000
    this.maxBytes = opts.maxBytes ?? 64 * 1024
  }

  async run(req: RunRequest): Promise<RunResult> {
    const dir = mkdtempSync(join(tmpdir(), 'lc-run-'))
    try {
      let script: string
      if (req.language === 'sql') {
        writeFileSync(join(dir, 'setup.sql'), req.setup ?? '')
        writeFileSync(join(dir, 'query.sql'), req.code)
        writeFileSync(
          join(dir, 'messages.json'),
          JSON.stringify({
            setup_failed: tMain('main.data.code.setup_failed', { error: '{error}' })
          })
        )
        writeFileSync(join(dir, 'run_sql.py'), SQL_RUNNER)
        script = 'run_sql.py'
      } else if (req.language === 'python' && req.trace?.length) {
        writeFileSync(join(dir, 'main.py'), req.code)
        writeFileSync(join(dir, 'trace.json'), JSON.stringify(req.trace))
        writeFileSync(join(dir, 'run_trace.py'), TRACE_RUNNER)
        const r = await this.exec(dir, 'run_trace.py')
        const file = join(dir, 'trace_result.json')
        return existsSync(file)
          ? { ...r, trace: JSON.parse(readFileSync(file, 'utf8')) as TraceTable }
          : r
      } else if (req.language === 'python' && req.tests?.length) {
        writeFileSync(join(dir, 'main.py'), req.code)
        writeFileSync(join(dir, 'tests.json'), JSON.stringify(req.tests))
        writeFileSync(join(dir, 'run_tests.py'), TESTS_RUNNER)
        const r = await this.exec(dir, 'run_tests.py')
        const file = join(dir, 'results.json')
        // A test his failing code kept from running is marked `not_run`; its words are added here.
        const tests: TestResult[] = existsSync(file)
          ? (
              JSON.parse(readFileSync(file, 'utf8')) as Array<TestResult & { not_run?: boolean }>
            ).map(({ not_run, ...t }) =>
              not_run ? { ...t, message: tMain('main.data.code.not_run_first') } : t
            )
          : req.tests.map((t) => ({
              name: t.name,
              ok: false,
              message: r.timedOut
                ? tMain('main.data.code.not_finished')
                : tMain('main.data.code.not_run')
            }))
        return { ...r, ok: r.ok && tests.every((t) => t.ok), tests }
      } else if (req.language === 'python') {
        writeFileSync(join(dir, 'main.py'), req.code)
        script = 'main.py'
      } else {
        return {
          output: tMain('main.data.code.cant_run_language', { language: req.language }),
          ok: false,
          timedOut: false,
          ms: 0
        }
      }
      return await this.exec(dir, script)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  /** Stops every run still going, and anything it started (the app is quitting). */
  stopAll(): void {
    for (const stop of [...this.live]) stop()
  }

  private exec(dir: string, script: string): Promise<RunResult> {
    const started = Date.now()
    return new Promise((resolve) => {
      const child = spawn(this.opts.python(), ['-I', '-u', '-X', 'utf8', script], {
        cwd: dir,
        // A short environment of its own: nothing of the app's or his shell's leaks in.
        env: {
          PATH: '/usr/bin:/bin',
          HOME: dir,
          LANG: 'en_GB.UTF-8',
          // Plots are drawn off screen; a window would never be seen.
          MPLBACKEND: 'Agg'
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        // Its own process group, so stopping it also stops anything it started.
        detached: true
      })
      const chunks: Buffer[] = []
      let size = 0
      let cut = false
      let timedOut = false
      let stopped = false
      let done = false
      let grace: ReturnType<typeof setTimeout> | undefined
      /** Kills the whole process group: his program and anything it started. */
      const killGroup = (): void => {
        try {
          if (child.pid) process.kill(-child.pid, 'SIGKILL')
        } catch {
          // already gone
        }
      }
      const stop = (): void => {
        killGroup()
        child.kill('SIGKILL')
        // A process that left the group can keep the output open; never wait for it for long.
        grace ??= setTimeout(() => finish(null), 1000)
      }
      const stopFromOutside = (): void => {
        stopped = true
        stop()
      }
      this.live.add(stopFromOutside)
      const take = (b: Buffer): void => {
        if (cut) return
        if (size + b.length > this.maxBytes) {
          chunks.push(b.subarray(0, this.maxBytes - size))
          cut = true
          stop()
          return
        }
        chunks.push(b)
        size += b.length
      }
      child.stdout.on('data', take)
      child.stderr.on('data', take)
      const timer = setTimeout(() => {
        timedOut = true
        stop()
      }, this.timeoutMs)
      // When his program ends, whatever it started in the background ends with it.
      child.on('exit', () => {
        killGroup()
        grace ??= setTimeout(() => finish(child.exitCode), 1000)
      })
      const finish = (code: number | null, error?: Error): void => {
        if (done) return
        done = true
        clearTimeout(timer)
        clearTimeout(grace)
        this.live.delete(stopFromOutside)
        child.stdout.destroy()
        child.stderr.destroy()
        let output = Buffer.concat(chunks).toString('utf8')
        if (error)
          output += `${tMain('main.data.code.python_not_started', { error: error.message })}\n`
        if (cut)
          output += `\n${tMain('main.data.code.cut_short', { kb: Math.round(this.maxBytes / 1024) })}\n`
        if (timedOut)
          output += `\n${tMain('main.data.code.stopped_after', { count: Math.round(this.timeoutMs / 1000) })}\n`
        else if (stopped) output += `\n${tMain('main.data.code.stopped')}\n`
        resolve({
          output,
          ok: code === 0 && !timedOut && !stopped && !cut && !error,
          timedOut,
          ms: Date.now() - started
        })
      }
      child.on('error', (e) => finish(null, e))
      child.on('close', (code) => finish(code))
    })
  }
}
