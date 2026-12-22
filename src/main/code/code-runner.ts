/**
 * Runs the code he writes in a code check, when he presses Run (design 2026-12-02). Claude never
 * runs anything: only his button reaches this.
 *
 * Each run is its own process (or a compile step, then the program), in a new empty folder that
 * is deleted afterwards, with no keyboard input, a time limit per step, and its output cut short
 * past a limit. Python runs as `python -I`, which ignores his environment variables and user
 * packages; SQL runs on a fresh in-memory SQLite database through Python's built-in sqlite3. The
 * other languages (code languages design 2026-12-15) run as commands.ts describes, with the tools
 * Toolchains finds or installs.
 */
import { spawn } from 'node:child_process'
import type { EventEmitter } from 'node:events'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import type { Readable } from 'node:stream'
import {
  languageOf,
  type CodeRun,
  type CodeTest,
  type KitId,
  type TestResult
} from '../../core/code/languages'
import { samePath } from '../db/project-repo'
import { ENTRY_POINTS, planProject, planRun, type Step, type Tools } from './commands'
import { outputDifference, type IoTest } from '../../core/project/io-test'
import { execProgram, type Exec } from './toolchains'
import type { TraceTable } from '../../core/code/trace'
import { tMain } from '../language/i18n'
import { sandboxProfile } from '../../core/code/sandbox-profile'

/** macOS's own sandbox launcher: every program a run starts goes through it. */
export const SANDBOX_EXEC = '/usr/bin/sandbox-exec'

/** Where the sandbox looks (sandbox-profile.ts): the app passes its own data folder and kits. */
export interface SandboxOptions {
  /** The launcher (SANDBOX_EXEC; tests point it elsewhere to see a run refused). */
  exec?: string
  /** His home folder (the user's home by default). */
  home?: string
  /** The app's own data folder, unreadable to runs except for `readable`. */
  appData?: string
  /** Folders in the app's data that runs read: the kits and the app's own Python. */
  readable?: string[]
}

/**
 * Apple's real tools behind the /usr/bin stand-ins. A stand-in asks xcrun, which writes a cache
 * into the Mac's temporary folder that a sandboxed run may not touch, so runs use these instead:
 * found once, outside the sandbox, and only when Apple's tools are installed (asking xcrun
 * without them would open Apple's installer).
 */
export interface AppleTools {
  /** The folder with clang, clang++, cc and ld. */
  bin: string
  /** The macOS SDK, as SDKROOT (so neither clang nor rustc asks xcrun for it). */
  sdk: string
  /** Apple's Python behind /usr/bin/python3. */
  python?: string
}

export async function findAppleTools(exec: Exec): Promise<AppleTools | null> {
  const selected = await exec('/usr/bin/xcode-select', ['-p'])
  if (selected.code !== 0 || !selected.stdout.trim()) return null
  const [clang, sdk, python] = await Promise.all(
    [['--find', 'clang'], ['--show-sdk-path'], ['--find', 'python3']].map((args) =>
      exec('/usr/bin/xcrun', args)
    )
  )
  if (clang.code !== 0 || !clang.stdout.trim() || sdk.code !== 0 || !sdk.stdout.trim()) return null
  return {
    bin: dirname(clang.stdout.trim()),
    sdk: sdk.stdout.trim(),
    ...(python.code === 0 && python.stdout.trim() ? { python: python.stdout.trim() } : {})
  }
}

/** The /usr/bin stand-ins a run can name (commands.ts, findPython). */
const STAND_INS = new Set(['/usr/bin/clang', '/usr/bin/clang++', '/usr/bin/python3'])

/** A step with Apple's stand-in swapped for the real tool, and the SDK and linker on hand. */
export function withAppleTools(step: Step, apple: AppleTools | null): Step {
  if (!apple) return step
  let command = step.command
  if (STAND_INS.has(command))
    command =
      command === '/usr/bin/python3'
        ? (apple.python ?? command)
        : join(apple.bin, basename(command))
  return {
    ...step,
    command,
    // rustc links with `cc`: the real one comes first on the PATH.
    env: {
      ...step.env,
      PATH: `${apple.bin}:${step.env.PATH ?? '/usr/bin:/bin'}`,
      SDKROOT: apple.sdk
    }
  }
}

/** A path as the sandbox sees it: with symlinks resolved, or as given if it isn't there. */
const real = (p: string): string => {
  try {
    return realpathSync(p)
  } catch {
    return p
  }
}

export interface RunRequest {
  language: string
  code: string
  setup?: string
  /** Python: run these after his code and report each (Run tests). */
  tests?: CodeTest[]
  /** Python: record the real trace table of these variables (study tools design §10). */
  trace?: string[]
}

/** A whole code project to run: its files, and the io tests to run it against (none: Run). */
/** After this many tests that ran out of time, the rest are not run. */
const MAX_SLOW_TESTS = 2

export interface ProjectRunRequest {
  language: string
  files: Array<{ path: string; content: string }>
  tests?: IoTest[]
  /** With no tests: what is typed in while the program runs (none when left out). */
  stdin?: string
  /** Stops the run (his Stop button). */
  signal?: AbortSignal
}

export interface RunResult extends CodeRun {
  /**
   * The program's normal output alone, without its error output. Input/output tests compare
   * this, so a warning or his own debug print to stderr never fails a correct program.
   */
  stdout?: string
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

/** A running process, as the runner needs it. */
interface ChildLike extends EventEmitter {
  pid?: number
  stdout: Readable | null
  stderr: Readable | null
  /** Stops it at once. */
  kill(): void
}

function spawnProgram(
  command: string,
  args: string[],
  opts: { cwd: string; env: Record<string, string>; stdin?: string }
): ChildLike {
  const child = spawn(command, args, {
    cwd: opts.cwd,
    env: opts.env,
    stdio: [opts.stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    // Its own process group, so stopping it also stops anything it started.
    detached: true
  })
  if (opts.stdin !== undefined && child.stdin) {
    // A program that stops reading early closes its end: that is no error of the run's.
    child.stdin.on('error', () => undefined)
    child.stdin.end(opts.stdin)
  }
  const killGroup = (): void => {
    try {
      if (child.pid) process.kill(-child.pid, 'SIGKILL')
    } catch {
      // already gone
    }
  }
  // When the program ends, whatever it started in the background ends with it.
  child.on('exit', killGroup)
  const killOne = child.kill.bind(child)
  return Object.assign(child, {
    kill: () => {
      killGroup()
      return killOne('SIGKILL')
    }
  }) as unknown as ChildLike
}

/** What the runner asks of Toolchains: where a kit's program is, installing it if it can. */
export interface KitFinder {
  locate(kit: KitId): Promise<string | null>
  ensure(kit: KitId): Promise<string | null>
}

/**
 * The run's own folder taken out of what it printed, so an error reads `main.cs(1,9)` rather than
 * a long temporary path (.NET names files in full; macOS shows /var as /private/var too).
 */
export function withoutRunDir(output: string, dirs: string[]): string {
  let out = output
  for (const d of [...new Set(dirs)].sort((a, b) => b.length - a.length))
    out = out.split(`${d}/`).join('')
  return out
}

export class CodeRunner {
  private readonly timeoutMs: number
  private readonly maxBytes: number
  /** Stops for the runs still going (the app calls stopAll when it quits). */
  private readonly live = new Set<() => void>()
  /** Apple's real tools, once found (looked for again until they are). */
  private apple: AppleTools | null = null

  constructor(
    private readonly opts: {
      python: () => string
      timeoutMs?: number
      maxBytes?: number
      /** The other languages' tools (none: only Python and SQL run). */
      kits?: KitFinder
      /** TypeScript's compiler file. */
      typescript?: string
      /** Where .NET keeps its caches between runs. */
      dotnetHome?: string
      /**
       * The Node.js program the app carries, for JavaScript and TypeScript (none: they don't run).
       * It runs sandboxed like every other program (security review 2026-12-18).
       */
      node?: string
      /** Where each run's own folder is made (the system's temporary folder by default). */
      tmp?: string
      /** The sandbox every program runs in (security review 2026-12-17). */
      sandbox?: SandboxOptions
      /** Runs the trusted lookups (xcode-select, xcrun) outside the sandbox. */
      lookup?: Exec
    }
  ) {
    this.timeoutMs = opts.timeoutMs ?? 10_000
    this.maxBytes = opts.maxBytes ?? 64 * 1024
  }

  async run(req: RunRequest): Promise<RunResult> {
    const dir = mkdtempSync(join(this.opts.tmp ?? tmpdir(), 'lc-run-'))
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
        const r = await this.python(dir, 'run_trace.py')
        const file = join(dir, 'trace_result.json')
        return existsSync(file)
          ? { ...r, trace: JSON.parse(readFileSync(file, 'utf8')) as TraceTable }
          : r
      } else if (req.language === 'python' && req.tests?.length) {
        writeFileSync(join(dir, 'main.py'), req.code)
        writeFileSync(join(dir, 'tests.json'), JSON.stringify(req.tests))
        writeFileSync(join(dir, 'run_tests.py'), TESTS_RUNNER)
        const r = await this.python(dir, 'run_tests.py')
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
      } else return await this.other(req, dir)
      return await this.python(dir, script)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  /**
   * Runs a whole code project (12-16 design): his files in a folder of their own, built once,
   * then the program run once (Run) or once for each io test, with the test's input typed in.
   * Same sandbox, limits and clean-up as a single file.
   */
  async runProject(req: ProjectRunRequest): Promise<RunResult> {
    const dir = mkdtempSync(join(this.opts.tmp ?? tmpdir(), 'lc-run-'))
    // "Main.py" is main.py on the Mac's disk, so it is where the program starts here too.
    const entry = ENTRY_POINTS[req.language]
    const start = entry
      ? samePath(
          entry,
          req.files.map((f) => f.path)
        )
      : null
    const files = req.files.map((f) => (f.path === start ? { ...f, path: entry } : f))
    try {
      for (const f of files) {
        mkdirSync(dirname(join(dir, f.path)), { recursive: true })
        writeFileSync(join(dir, f.path), f.content)
      }
      const tools = {
        ...(req.language === 'python' ? { xcode: false } : await this.tools(req.language)),
        python: this.opts.python()
      }
      const plan = planProject(
        req.language,
        files.map((f) => f.path),
        dir,
        tools
      )
      const notRun = (output: string, extra: Partial<RunResult> = {}): RunResult => ({
        output,
        ok: false,
        timedOut: false,
        ms: 0,
        ...extra,
        ...(req.tests?.length
          ? {
              tests: req.tests.map((t) => ({
                name: t.name,
                ok: false,
                message: tMain('main.data.code.not_run')
              }))
            }
          : {})
      })
      if (plan === null)
        return notRun(tMain('main.data.code.cant_run_language', { language: req.language }))
      if ('noEntry' in plan) return notRun(tMain('main.data.code.no_entry', { file: plan.noEntry }))
      if ('missing' in plan)
        return notRun(
          tMain(`main.data.code.missing.${plan.missing}`, {
            language: languageOf(req.language).label
          }),
          { missing: true }
        )
      for (const [name, text] of Object.entries(plan.files)) writeFileSync(join(dir, name), text)
      const clean = (out: string): string => withoutRunDir(out, [dir, realpathSync(dir)])
      let output = ''
      let ms = 0
      for (const step of plan.build) {
        const r = await this.exec(dir, step, this.maxBytes - Buffer.byteLength(output), req.signal)
        output += r.output
        ms += r.ms
        if (!r.ok) {
          const failed = notRun(clean(output), { timedOut: r.timedOut })
          return {
            ...failed,
            ms,
            ...(failed.tests
              ? {
                  tests: failed.tests.map((t) => ({
                    ...t,
                    message: tMain('main.data.code.not_built')
                  }))
                }
              : {})
          }
        }
      }
      if (req.language === 'csharp' && tools.dotnetHome)
        writeFileSync(join(tools.dotnetHome, FIRST_BUILD_DONE), '')
      if (!req.tests?.length) {
        const r = await this.exec(
          dir,
          req.stdin === undefined ? plan.run : { ...plan.run, stdin: req.stdin },
          this.maxBytes - Buffer.byteLength(output),
          req.signal
        )
        return { ...r, output: clean(output + r.output), ms: ms + r.ms }
      }
      const tests: TestResult[] = []
      let slow = 0
      for (const t of req.tests) {
        // A program that never ends would take the full time on every test: two are enough to know.
        if (req.signal?.aborted || slow >= MAX_SLOW_TESTS) {
          tests.push({ name: t.name, ok: false, message: tMain('main.data.code.not_finished') })
          continue
        }
        const r = await this.exec(dir, { ...plan.run, stdin: t.input }, this.maxBytes, req.signal)
        ms += r.ms
        if (r.timedOut) slow++
        tests.push(this.ioResult(t, r, clean))
      }
      return { output: clean(output), ok: tests.every((t) => t.ok), timedOut: false, ms, tests }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  /** One io test's result: passed, or why not (the first difference, or how the run ended). */
  private ioResult(t: IoTest, r: RunResult, clean: (s: string) => string): TestResult {
    if (r.timedOut)
      return { name: t.name, ok: false, message: tMain('main.data.code.io_timed_out') }
    const diff = outputDifference(t, r.stdout ?? r.output)
    if (r.ok && !diff) return { name: t.name, ok: true }
    if (!r.ok) {
      const last = clean(r.output).trim().split('\n').at(-1) ?? ''
      return {
        name: t.name,
        ok: false,
        message: tMain('main.data.code.io_error', { error: last.slice(0, 200) })
      }
    }
    return {
      name: t.name,
      ok: false,
      message:
        diff!.kind === 'missing'
          ? tMain('main.data.code.io_missing', { expected: diff!.expected })
          : diff!.got === ''
            ? tMain('main.data.code.io_line_absent', {
                line: diff!.line,
                expected: diff!.expected
              })
            : diff!.expected === ''
              ? tMain('main.data.code.io_line_extra', { line: diff!.line, got: diff!.got })
              : tMain('main.data.code.io_line', {
                  line: diff!.line,
                  expected: diff!.expected,
                  got: diff!.got
                })
    }
  }

  /** Stops every run still going, and anything it started (the app is quitting). */
  stopAll(): void {
    for (const stop of [...this.live]) stop()
  }

  /** The tools a language needs, installed first when they are missing and can be. */
  private async tools(language: string): Promise<Tools> {
    const kits = this.opts.kits
    const tools: Tools = {
      xcode: false,
      typescript: this.opts.typescript,
      node: this.opts.node,
      runMs: this.timeoutMs
    }
    if (!kits) return tools
    if (['c', 'cpp', 'rust'].includes(language)) tools.xcode = (await kits.locate('xcode')) !== null
    // Rust is only downloaded when Apple's linker is there to finish its programs.
    if (language === 'rust' && tools.xcode) tools.rustc = await kits.ensure('rust')
    if (language === 'java') tools.java = await kits.ensure('java')
    if (language === 'csharp') {
      tools.dotnet = await kits.ensure('dotnet')
      const home = this.opts.dotnetHome
      if (home) {
        mkdirSync(home, { recursive: true })
        tools.dotnetHome = home
        tools.dotnetFirst = !existsSync(join(home, FIRST_BUILD_DONE))
      }
      // .NET 10 keeps a single-file program's build in ~/Library/Application Support/dotnet/
      // runfile, found through macOS itself (HOME and --artifacts-path don't move it). It is made
      // here, outside the sandbox, and C# runs may write in it and nowhere else of his.
      const runfile = join(
        this.opts.sandbox?.home ?? homedir(),
        'Library',
        'Application Support',
        'dotnet',
        'runfile'
      )
      try {
        mkdirSync(runfile, { recursive: true })
        tools.dotnetRunfile = runfile
      } catch {
        // Unwritable: the build then says so itself.
      }
    }
    return tools
  }

  /** A language other than Python and SQL: its steps one after another, or why it can't run. */
  private async other(req: RunRequest, dir: string): Promise<RunResult> {
    const tools = await this.tools(req.language)
    const plan = planRun(req.language, req.code, dir, tools)
    if (plan === null)
      return {
        output: tMain('main.data.code.cant_run_language', { language: req.language }),
        ok: false,
        timedOut: false,
        ms: 0
      }
    if ('missing' in plan)
      return {
        output: tMain(`main.data.code.missing.${plan.missing}`, {
          language: languageOf(req.language).label
        }),
        ok: false,
        timedOut: false,
        missing: true,
        ms: 0
      }
    for (const [name, text] of Object.entries(plan.files)) writeFileSync(join(dir, name), text)
    let output = ''
    let ms = 0
    let last: RunResult | null = null
    for (const step of plan.steps) {
      const r = await this.exec(dir, step, this.maxBytes - Buffer.byteLength(output))
      output += r.output
      ms += r.ms
      last = { ...r, output, ms }
      if (!r.ok) break
    }
    if (last?.ok && req.language === 'csharp' && tools.dotnetHome)
      writeFileSync(join(tools.dotnetHome, FIRST_BUILD_DONE), '')
    if (last) last.output = withoutRunDir(last.output, [dir, realpathSync(dir)])
    return last ?? { output: '', ok: true, timedOut: false, ms: 0 }
  }

  private python(dir: string, script: string): Promise<RunResult> {
    return this.exec(dir, {
      command: this.opts.python(),
      args: ['-I', '-u', '-X', 'utf8', script],
      env: {
        PATH: '/usr/bin:/bin',
        HOME: dir,
        LANG: 'en_GB.UTF-8',
        // Plots are drawn off screen; a window would never be seen.
        MPLBACKEND: 'Agg'
      },
      timeoutMs: this.timeoutMs
    })
  }

  private async appleTools(): Promise<AppleTools | null> {
    this.apple ??= await findAppleTools(this.opts.lookup ?? execProgram)
    return this.apple
  }

  private async exec(
    dir: string,
    given: Step,
    maxBytes = this.maxBytes,
    signal?: AbortSignal
  ): Promise<RunResult> {
    const step = withAppleTools(given, await this.appleTools())
    return this.start(dir, step, given.command, maxBytes, signal)
  }

  /** `named` is the command the step was planned with (before any stand-in was swapped). */
  private start(
    dir: string,
    step: Step,
    named: string,
    maxBytes: number,
    signal?: AbortSignal
  ): Promise<RunResult> {
    const started = Date.now()
    const limit = Math.max(0, maxBytes)
    return new Promise((resolve) => {
      const sandbox = this.opts.sandbox ?? {}
      const opts = {
        cwd: dir,
        // Temporary files go in the run's folder (the only place it may write), and Apple's tool
        // finder (xcrun) keeps no cache of its own.
        env: { ...step.env, TMPDIR: `${real(dir)}/`, XCRUN_NOCACHE: '1' },
        ...(step.stdin !== undefined ? { stdin: step.stdin } : {})
      }
      const sandboxExec = sandbox.exec ?? SANDBOX_EXEC
      // Never run outside the sandbox: without its launcher, nothing runs at all.
      if (!existsSync(sandboxExec)) {
        resolve({
          output: `${tMain('main.data.code.no_sandbox')}\n`,
          ok: false,
          timedOut: false,
          ms: 0
        })
        return
      }
      const readable = [...(sandbox.readable ?? []), ...(step.readable ?? [])].map(real)
      let child: ChildLike
      try {
        child = spawnProgram(
          sandboxExec,
          [
            '-p',
            sandboxProfile({
              home: real(sandbox.home ?? homedir()),
              writable: [real(dir), ...(step.writable ?? []).map(real)],
              appData: sandbox.appData && real(sandbox.appData),
              ...(readable.length ? { readable } : {})
            }),
            step.command,
            ...step.args
          ],
          opts
        )
      } catch (e) {
        resolve({
          output: `${tMain('main.data.code.program_not_started', { error: e instanceof Error ? e.message : String(e) })}\n`,
          ok: false,
          timedOut: false,
          ms: 0
        })
        return
      }
      const chunks: Buffer[] = []
      let size = 0
      let cut = false
      let timedOut = false
      let stopped = false
      let done = false
      let exitCode: number | null = null
      let grace: ReturnType<typeof setTimeout> | undefined
      const stop = (): void => {
        child.kill()
        // A process that left the group can keep the output open; never wait for it for long.
        grace ??= setTimeout(() => finish(null), 1000)
      }
      const stopFromOutside = (): void => {
        stopped = true
        stop()
      }
      this.live.add(stopFromOutside)
      if (signal?.aborted) stopFromOutside()
      else signal?.addEventListener('abort', stopFromOutside, { once: true })
      /** The normal output on its own, for tests; `chunks` keeps both streams for him to read. */
      const outChunks: Buffer[] = []
      const take = (b: Buffer, normal: boolean): void => {
        if (cut) return
        if (size + b.length > limit) {
          b = b.subarray(0, limit - size)
          cut = true
          stop()
        } else size += b.length
        chunks.push(b)
        if (normal) outChunks.push(b)
      }
      child.stdout?.on('data', (b: Buffer) => take(b, true))
      child.stderr?.on('data', (b: Buffer) => take(b, false))
      const timer = setTimeout(() => {
        timedOut = true
        stop()
      }, step.timeoutMs)
      child.on('exit', (code: number | null) => {
        exitCode = code
        grace ??= setTimeout(() => finish(code), 1000)
      })
      const finish = (code: number | null, error?: Error): void => {
        if (done) return
        done = true
        clearTimeout(timer)
        clearTimeout(grace)
        this.live.delete(stopFromOutside)
        signal?.removeEventListener('abort', stopFromOutside)
        child.stdout?.destroy()
        child.stderr?.destroy()
        let output = Buffer.concat(chunks).toString('utf8')
        if (error)
          output += `${tMain(
            named === this.opts.python()
              ? 'main.data.code.python_not_started'
              : 'main.data.code.program_not_started',
            { error: error.message }
          )}\n`
        if (cut)
          output += `\n${tMain('main.data.code.cut_short', { kb: Math.round(this.maxBytes / 1024) })}\n`
        if (timedOut)
          output += `\n${tMain('main.data.code.stopped_after', { count: Math.round(step.timeoutMs / 1000) })}\n`
        else if (stopped) output += `\n${tMain('main.data.code.stopped')}\n`
        resolve({
          output,
          stdout: Buffer.concat(outChunks).toString('utf8'),
          ok: code === 0 && !timedOut && !stopped && !cut && !error,
          timedOut,
          ms: Date.now() - started
        })
      }
      child.on('error', (e: Error) => finish(null, e))
      child.on('close', (code: number | null) => finish(code ?? exitCode))
    })
  }
}

/** Written once a .NET run has built its caches: later builds get the shorter limit. */
const FIRST_BUILD_DONE = '.first-build-done'
