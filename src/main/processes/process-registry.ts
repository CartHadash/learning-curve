/**
 * Starts Claude Code for the Agent SDK in its own process group, keeps a record of every one in
 * the data folder, and stops whole groups: on Stop, when the app quits, and (for anything an
 * earlier run left behind after a crash) on the next launch. Stopping asks politely (SIGTERM),
 * then forces it (SIGKILL) after a grace period.
 */
import { execFile, spawn, type ChildProcess, type ChildProcessByStdio } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import {
  leftovers,
  parseEntries,
  type Job,
  type Observed,
  type ProcessEntry
} from '../../core/processes/claude-processes'

/** What the Agent SDK passes to `spawnClaudeCodeProcess`. */
export interface SpawnRequest {
  command: string
  args: string[]
  cwd?: string
  env: NodeJS.ProcessEnv
  signal: AbortSignal
}

interface Running {
  entry: ProcessEntry
  child: ChildProcess
  stopping?: Promise<void>
}

const STDERR_KEEP = 4096

const LSTART = /^\s*(\d+)\s+(\w{3} \w{3} [ \d]\d \d\d:\d\d:\d\d \d{4})\s+(.*)$/

/** Start time and command line of each live process among `pids` (absent ones are left out). */
export function observeProcesses(pids: number[]): Promise<Map<number, Observed>> {
  const out = new Map<number, Observed>()
  if (!pids.length) return Promise.resolve(out)
  return new Promise((resolve) => {
    execFile(
      'ps',
      ['-o', 'pid=,lstart=,command=', '-p', pids.join(',')],
      { env: { ...process.env, LC_ALL: 'C' } },
      (_err, stdout) => {
        // ps exits 1 when none of them exist: that is an empty answer, not a failure.
        for (const line of String(stdout ?? '').split('\n')) {
          const m = LSTART.exec(line)
          if (m) out.set(Number(m[1]), { pid: Number(m[1]), startedAt: m[2], command: m[3] })
        }
        resolve(out)
      }
    )
  })
}

/** Whether a process (or, given a negative id, a process group) still exists. */
const exists = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * Signals the process group and, in case the process isn't its group's leader (or the group is
 * already gone while it lives on), the process itself.
 */
const signal = (pid: number, pgid: number, sig: NodeJS.Signals): void => {
  for (const target of [-pgid, pid])
    try {
      process.kill(target, sig)
    } catch {
      // ESRCH: already gone.
    }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

const gone = (pid: number, pgid: number): boolean => !exists(-pgid) && !exists(pid)

async function waitGone(pid: number, pgid: number, ms: number): Promise<boolean> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (gone(pid, pgid)) return true
    await sleep(25)
  }
  return gone(pid, pgid)
}

/** SIGTERM, then SIGKILL if anything of it is still there after the grace. */
async function endProcess(pid: number, pgid: number, graceMs: number): Promise<void> {
  signal(pid, pgid, 'SIGTERM')
  if (await waitGone(pid, pgid, graceMs)) return
  signal(pid, pgid, 'SIGKILL')
  await waitGone(pid, pgid, 1000)
}

export class ProcessRegistry {
  private readonly running = new Map<string, Running>()
  /** Runs with no process of their own (API providers): listed and stoppable, never recorded. */
  private readonly tracked = new Map<string, { job: Job; stop: () => void }>()
  private readonly stoppedChildren = new WeakSet<ChildProcess>()
  /** The end of each Claude's error output: the SDK only reports "exited with code 1", and the
   * reason (a lost session, signed out) is in what Claude printed. */
  private readonly stderr = new WeakMap<ChildProcess, string>()
  private readonly listeners = new Set<() => void>()
  private readonly file: string
  private readonly appPid: number
  private readonly graceMs: number
  private readonly observe: (pids: number[]) => Promise<Map<number, Observed>>
  /** What earlier runs recorded, read before this run writes anything. */
  private readonly earlier: ProcessEntry[]

  constructor(opts: {
    file: string
    appPid?: number
    graceMs?: number
    observe?: (pids: number[]) => Promise<Map<number, Observed>>
  }) {
    this.file = opts.file
    this.appPid = opts.appPid ?? process.pid
    this.graceMs = opts.graceMs ?? 3000
    this.observe = opts.observe ?? observeProcesses
    this.earlier = this.readOthers()
  }

  /** Starts Claude for one job, in a process group of its own, and records it. */
  spawn(job: Job, req: SpawnRequest): ChildProcessByStdio<Writable, Readable, Readable> {
    const child = spawn(req.command, req.args, {
      cwd: req.cwd,
      env: req.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: true
    })
    // Always read it (a full pipe would stall Claude), keeping only the last few KB.
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) =>
      this.stderr.set(child, ((this.stderr.get(child) ?? '') + chunk).slice(-STDERR_KEEP))
    )
    const pid = child.pid
    if (pid === undefined) return child // it failed to start; the SDK sees the 'error' event
    const id = randomUUID()
    const entry: ProcessEntry = {
      id,
      pid,
      pgid: pid,
      startedAt: null,
      command: req.command,
      appPid: this.appPid,
      job
    }
    this.running.set(id, { entry, child })
    this.save()
    this.changed()
    child.once('exit', () => {
      this.running.delete(id)
      this.save()
      this.changed()
    })
    void this.observe([pid]).then((seen) => {
      const s = seen.get(pid)
      if (s && this.running.has(id)) {
        entry.startedAt = s.startedAt
        this.save()
      }
    })
    if (req.signal.aborted) void this.stop(id)
    else req.signal.addEventListener('abort', () => void this.stop(id), { once: true })
    return child
  }

  /**
   * Lists a run that has no process (a request to an API provider) beside the Claude processes,
   * so the sidebar shows it and its Stop calls `stop`. It is not written to the record file, so
   * the next launch never sweeps it. Returns "done", which takes it off the list.
   */
  track(job: Job, stop: () => void): () => void {
    const id = randomUUID()
    this.tracked.set(id, { job, stop })
    this.changed()
    return () => {
      if (this.tracked.delete(id)) this.changed()
    }
  }

  /** The jobs running now: Claude processes oldest first, then runs without a process. */
  list(): { id: string; job: Job }[] {
    return [
      ...[...this.running.values()].map((r) => ({ id: r.entry.id, job: r.entry.job })),
      ...[...this.tracked].map(([id, t]) => ({ id, job: t.job }))
    ]
  }

  /** Ends the job: a process's whole group, or a tracked run's abort. Does nothing if it has ended. */
  stop(id: string): Promise<void> {
    const t = this.tracked.get(id)
    if (t) {
      this.tracked.delete(id)
      this.changed()
      t.stop()
      return Promise.resolve()
    }
    const r = this.running.get(id)
    if (!r) return Promise.resolve()
    if (!r.stopping) {
      this.stoppedChildren.add(r.child)
      r.stopping = endProcess(r.entry.pid, r.entry.pgid, this.graceMs)
    }
    return r.stopping
  }

  async stopAll(): Promise<void> {
    await Promise.all(this.list().map((j) => this.stop(j.id)))
  }

  /** The last few KB Claude printed to its error output ('' if nothing). */
  stderrTail(child: ChildProcess): string {
    return this.stderr.get(child) ?? ''
  }

  /** True when this registry stopped the process (so its job ended because of Stop, not a fault). */
  stopped(child: ChildProcess): boolean {
    return this.stoppedChildren.has(child)
  }

  /** Stops what an earlier run of the app left running, and returns those jobs. */
  async sweep(): Promise<Job[]> {
    const old = this.earlier
    const seen = await this.observe(old.map((e) => e.pid))
    const appAlive = (pid: number): boolean => pid === this.appPid || exists(pid)
    const left = leftovers(old, seen, appAlive)
    await Promise.all(left.map((e) => endProcess(e.pid, e.pgid, this.graceMs)))
    this.save()
    return left.map((e) => e.job)
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private changed(): void {
    for (const fn of this.listeners) fn()
  }

  /** Entries in the file that another app process wrote. */
  private readOthers(): ProcessEntry[] {
    let text: string | null = null
    try {
      text = readFileSync(this.file, 'utf8')
    } catch {
      // No file yet.
    }
    return parseEntries(text).filter((e) => e.appPid !== this.appPid)
  }

  /**
   * Writes this app's entries, keeping those of another copy of the app that is still running on
   * the same data folder. Entries of apps that are gone are dropped (the sweep reads its own
   * snapshot, taken when the registry was made).
   */
  private save(): void {
    const keep = this.readOthers().filter((e) => exists(e.appPid))
    const mine = [...this.running.values()].map((r) => r.entry)
    try {
      writeFileSync(`${this.file}.tmp`, JSON.stringify([...keep, ...mine], null, 1))
      renameSync(`${this.file}.tmp`, this.file)
    } catch {
      // The record is a safety net; never let it break a lesson.
    }
  }
}
