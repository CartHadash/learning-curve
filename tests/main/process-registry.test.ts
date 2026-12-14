// Uses real /bin/sh and sleep processes in their own process groups; never Claude.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  observeProcesses,
  ProcessRegistry,
  type SpawnRequest
} from '../../src/main/processes/process-registry'
import type { Job, ProcessEntry } from '../../src/core/processes/claude-processes'

let dir: string
let file: string
const started: number[] = []
const job: Job = { kind: 'paper-write', label: 'writing a paper' }

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const until = async (ok: () => boolean, ms = 2000): Promise<boolean> => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (ok()) return true
    await new Promise((r) => setTimeout(r, 25))
  }
  return ok()
}
const sh = (script: string, signal = new AbortController().signal): SpawnRequest => ({
  command: '/bin/sh',
  args: ['-c', script],
  env: process.env,
  signal
})
const childrenOf = (pid: number): number[] => {
  try {
    return execFileSync('pgrep', ['-P', String(pid)], { encoding: 'utf8' })
      .trim()
      .split('\n')
      .filter(Boolean)
      .map(Number)
  } catch {
    return []
  }
}
const recorded = (): ProcessEntry[] => JSON.parse(readFileSync(file, 'utf8')) as ProcessEntry[]

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'lc-proc-'))
  file = join(dir, 'claude-processes.json')
})

afterEach(() => {
  for (const pid of started)
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      /* already gone */
    }
  started.length = 0
  rmSync(dir, { recursive: true, force: true })
  vi.restoreAllMocks()
})

describe('ProcessRegistry', () => {
  it('spawn records the process with its group and start time, and forgets it on exit', async () => {
    const reg = new ProcessRegistry({ file })
    const child = reg.spawn(job, sh('sleep 0.3'))
    started.push(child.pid!)
    expect(reg.list()).toEqual([{ id: expect.any(String), job }])
    expect(await until(() => recorded()[0]?.startedAt !== null)).toBe(true)
    const [e] = recorded()
    expect(e.pid).toBe(child.pid)
    expect(e.pgid).toBe(child.pid)
    expect(e.command).toBe('/bin/sh')
    await new Promise((r) => child.once('exit', r))
    expect(reg.list()).toEqual([])
    expect(recorded()).toEqual([])
  })

  it('stop ends the whole group, children included', async () => {
    const reg = new ProcessRegistry({ file })
    const child = reg.spawn(job, sh('sleep 30 & sleep 30'))
    started.push(child.pid!)
    expect(await until(() => childrenOf(child.pid!).length > 0)).toBe(true)
    const [grandchild] = childrenOf(child.pid!)
    await reg.stop(reg.list()[0].id)
    expect(await until(() => !alive(child.pid!) && !alive(grandchild), 1000)).toBe(true)
    expect(reg.stopped(child)).toBe(true)
  })

  it('stop forces a group that ignores SIGTERM after the grace', async () => {
    const reg = new ProcessRegistry({ file, graceMs: 300 })
    const child = reg.spawn(job, sh('trap "" TERM; sleep 30 & wait'))
    started.push(child.pid!)
    await until(() => childrenOf(child.pid!).length > 0)
    const t0 = Date.now()
    await reg.stop(reg.list()[0].id)
    expect(await until(() => !alive(child.pid!), 1000)).toBe(true)
    expect(Date.now() - t0).toBeLessThan(1500)
  })

  it('stop twice, or after exit, does nothing', async () => {
    const reg = new ProcessRegistry({ file })
    const child = reg.spawn(job, sh('exit 0'))
    const id = reg.list()[0].id
    await new Promise((r) => child.once('exit', r))
    const kill = vi.spyOn(process, 'kill')
    await reg.stop(id)
    await reg.stop(id)
    expect(kill).not.toHaveBeenCalled()
  })

  it('aborting the request signal stops the process', async () => {
    const reg = new ProcessRegistry({ file })
    const abort = new AbortController()
    const child = reg.spawn(job, sh('sleep 30', abort.signal))
    started.push(child.pid!)
    abort.abort()
    expect(await until(() => !alive(child.pid!))).toBe(true)
    expect(reg.stopped(child)).toBe(true)
  })

  it('a corrupt record file is read as empty and rewritten', async () => {
    writeFileSync(file, '{')
    const reg = new ProcessRegistry({ file })
    const child = reg.spawn(job, sh('sleep 30'))
    started.push(child.pid!)
    expect(recorded()).toHaveLength(1)
    await reg.stop(reg.list()[0].id)
  })

  it('sweep stops only true leftovers and clears the file', async () => {
    const left = spawn('/bin/sleep', ['30'], { detached: true, stdio: 'ignore' })
    const other = spawn('/bin/sleep', ['31'], { detached: true, stdio: 'ignore' })
    left.unref()
    other.unref()
    started.push(left.pid!, other.pid!)
    const seen = await observeProcesses([left.pid!, other.pid!])
    const at = (pid: number, startedAt: string | null): ProcessEntry => ({
      id: `p${pid}`,
      pid,
      pgid: pid,
      startedAt,
      command: '/bin/sleep',
      appPid: 99999, // macOS process ids stop below this: the app that started it is gone
      job
    })
    writeFileSync(
      file,
      JSON.stringify([
        at(left.pid!, seen.get(left.pid!)!.startedAt),
        at(other.pid!, 'Thu Jan  1 00:00:00 2026')
      ])
    )
    const reg = new ProcessRegistry({ file, graceMs: 300 })
    expect(await reg.sweep()).toEqual([job])
    expect(await until(() => !alive(left.pid!), 1000)).toBe(true)
    expect(alive(other.pid!)).toBe(true)
    expect(recorded()).toEqual([])
  })

  it('sweep still finds leftovers when Claude was started before it ran', async () => {
    const left = spawn('/bin/sleep', ['32'], { detached: true, stdio: 'ignore' })
    left.unref()
    started.push(left.pid!)
    const seen = await observeProcesses([left.pid!])
    const old: ProcessEntry = {
      id: 'old',
      pid: left.pid!,
      pgid: left.pid!,
      startedAt: seen.get(left.pid!)!.startedAt,
      command: '/bin/sleep',
      appPid: 99999,
      job
    }
    writeFileSync(file, JSON.stringify([old]))
    const reg = new ProcessRegistry({ file, graceMs: 300 })
    const child = reg.spawn(job, sh('sleep 30')) // a lesson starts before the sweep
    started.push(child.pid!)
    expect(await reg.sweep()).toEqual([job])
    expect(await until(() => !alive(left.pid!), 1000)).toBe(true)
    expect(recorded().map((e) => e.pid)).toEqual([child.pid])
    await reg.stopAll()
  })

  it('sweep also ends a leftover that does not lead its own process group', async () => {
    // Started without its own group (it shares the test's group, which is never signalled).
    const left = spawn('/bin/sleep', ['33'], { stdio: 'ignore' })
    const seen = await observeProcesses([left.pid!])
    writeFileSync(
      file,
      JSON.stringify([
        {
          id: 'old',
          pid: left.pid!,
          pgid: left.pid!,
          startedAt: seen.get(left.pid!)!.startedAt,
          command: '/bin/sleep',
          appPid: 99999,
          job
        }
      ])
    )
    const reg = new ProcessRegistry({ file, graceMs: 300 })
    expect(await reg.sweep()).toEqual([job])
    expect(await until(() => left.exitCode !== null || left.signalCode !== null, 1000)).toBe(true)
  })

  it("keeps the end of Claude's error output, for telling errors apart", async () => {
    const reg = new ProcessRegistry({ file })
    const child = reg.spawn(job, sh('echo "No conversation found with session ID abc" >&2; exit 1'))
    await new Promise((r) => child.once('exit', r))
    await new Promise((r) => setTimeout(r, 20))
    expect(reg.stderrTail(child)).toContain('No conversation found')
  })
})

describe('ProcessRegistry: runs without a process (API providers)', () => {
  const apiJob: Job = { kind: 'lesson', label: 'the lesson “Tracked”', sessionId: 's1' }

  it('track lists a job and stop calls its abort', async () => {
    const reg = new ProcessRegistry({ file })
    const changes = vi.fn()
    reg.onChange(changes)
    const child = reg.spawn(job, sh('sleep 2'))
    started.push(child.pid!)
    changes.mockClear()
    const abort = vi.fn()
    reg.track(apiJob, abort)
    expect(changes).toHaveBeenCalledTimes(1)
    const listed = reg.list()
    expect(listed).toHaveLength(2)
    expect(listed[0].job).toEqual(job)
    expect(listed[1]).toEqual({ id: expect.any(String), job: apiJob })
    expect(listed[1].id).not.toBe(listed[0].id)
    expect(readFileSync(file, 'utf8')).not.toContain('Tracked')

    changes.mockClear()
    await reg.stop(listed[1].id)
    expect(abort).toHaveBeenCalledTimes(1)
    expect(reg.list().map((j) => j.job)).toEqual([job])
    expect(changes).toHaveBeenCalledTimes(1)
    await reg.stop(listed[1].id)
    expect(abort).toHaveBeenCalledTimes(1)
  })

  it('"done" removes the job without stopping it, and tells listeners', () => {
    const reg = new ProcessRegistry({ file })
    const changes = vi.fn()
    reg.onChange(changes)
    const abort = vi.fn()
    const done = reg.track(apiJob, abort)
    expect(reg.list()).toHaveLength(1)
    changes.mockClear()
    done()
    expect(reg.list()).toEqual([])
    expect(abort).not.toHaveBeenCalled()
    expect(changes).toHaveBeenCalledTimes(1)
    done()
    expect(changes).toHaveBeenCalledTimes(1)
  })

  it('a tracked job is never recorded or swept, and stopAll stops it', async () => {
    const reg = new ProcessRegistry({ file })
    const abort = vi.fn()
    reg.track(apiJob, abort)
    const child = reg.spawn(job, sh('sleep 2'))
    started.push(child.pid!)
    expect(recorded().map((e) => e.job)).toEqual([job])
    const later = new ProcessRegistry({ file, appPid: 999999 })
    expect(JSON.stringify(await later.sweep())).not.toContain('Tracked')
    await reg.stopAll()
    expect(abort).toHaveBeenCalledTimes(1)
    expect(reg.list()).toEqual([])
  })
})
