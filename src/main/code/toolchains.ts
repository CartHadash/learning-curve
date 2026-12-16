/**
 * Finds each language's tools on this Mac, and installs the missing ones (code languages design
 * 2026-12-15). The Mac's own kit is used when it has a suitable one; otherwise the app's own copy
 * in `toolchains/`, downloaded the first time it is needed. C and C++ use Apple's compilers,
 * which only Apple's own installer window adds, opened when he presses Install.
 */
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import type { KitId } from '../../core/code/languages'
import {
  DOWNLOAD_KITS,
  clearPartials,
  installKit,
  kitDir,
  kitProgram,
  removeKit,
  type Arch,
  type DownloadKit,
  type Fetch
} from './kits'
import type { InstallStep, KitStatus } from '../../core/code/kit-status'

export interface ExecResult {
  code: number | null
  stdout: string
  stderr: string
}

/** Starts a program and waits for it (a fake in tests). */
export type Exec = (
  command: string,
  args: string[],
  opts?: { env?: Record<string, string>; timeoutMs?: number }
) => Promise<ExecResult>

export const execProgram: Exec = (command, args, opts = {}) =>
  new Promise((resolve) => {
    execFile(
      command,
      args,
      {
        env: opts.env ?? { PATH: '/usr/bin:/bin' },
        timeout: opts.timeoutMs ?? 10_000,
        maxBuffer: 1024 * 1024
      },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === 'number' ? error.code : null) : 0
        resolve({ code, stdout: String(stdout), stderr: String(stderr) })
      }
    )
  })

/**
 * Apple's developer folder, or null. Only `xcode-select -p` is asked: the /usr/bin compilers
 * (clang, cc, xcrun) open Apple's installer window when the tools are missing, so they are never
 * started before this has found them.
 */
export async function findXcode(
  exec: Exec,
  exists: (p: string) => boolean
): Promise<string | null> {
  const r = await exec('/usr/bin/xcode-select', ['-p'])
  const dir = r.stdout.trim()
  return r.code === 0 && dir && exists(dir) ? dir : null
}

/**
 * The Mac's own rustc. ~/.cargo/bin/rustc is rustup's stand-in, which needs his home folder to
 * find the real compiler, so the real one is found once here and runs on its own.
 */
export async function findMacRust(
  home: string,
  exec: Exec,
  exists: (p: string) => boolean
): Promise<string | null> {
  const rustup = join(home, '.cargo', 'bin', 'rustc')
  if (exists(rustup)) {
    const r = await exec(rustup, ['--print', 'sysroot'], {
      env: { PATH: `${join(home, '.cargo', 'bin')}:/usr/bin:/bin`, HOME: home }
    })
    const real = join(r.stdout.trim(), 'bin', 'rustc')
    if (r.code === 0 && r.stdout.trim() && exists(real)) return real
  }
  for (const p of ['/opt/homebrew/bin/rustc', '/usr/local/bin/rustc']) if (exists(p)) return p
  return null
}

/** The major version in `java -version`'s words ("1.8.0_491" is 8, "21.0.5" is 21). */
export function javaMajor(versionText: string): number | null {
  const m = /version "(\d+)(?:\.(\d+))?/.exec(versionText)
  if (!m) return null
  const first = Number(m[1])
  return first === 1 && m[2] ? Number(m[2]) : first
}

/**
 * The Mac's own Java, when it is a JDK of version 11 or later (one that runs a source file).
 * macOS's /usr/bin/java is a stand-in that offers to install Java, so it is never used.
 */
export async function findMacJava(
  exec: Exec,
  exists: (p: string) => boolean
): Promise<string | null> {
  const homes: string[] = []
  const r = await exec('/usr/libexec/java_home', ['-v', '11+'])
  if (r.code === 0 && r.stdout.trim()) homes.push(r.stdout.trim())
  homes.push('/opt/homebrew/opt/openjdk', '/usr/local/opt/openjdk')
  for (const home of homes) {
    const java = join(home, 'bin', 'java')
    if (!exists(java) || !exists(join(home, 'bin', 'javac'))) continue
    const v = await exec(java, ['-version'])
    const major = javaMajor(v.stderr + v.stdout)
    if (major !== null && major >= 11) return java
  }
  return null
}

/** Whether `dotnet --list-sdks` lists a .NET 10 (or later) SDK. */
export function hasDotnet10(listSdks: string): boolean {
  return listSdks.split('\n').some((l) => {
    const major = Number(/^(\d+)\./.exec(l.trim())?.[1])
    return major >= 10
  })
}

/** The Mac's own dotnet, when it has a .NET 10 SDK (file-based apps start in .NET 10). */
export async function findMacDotnet(
  home: string,
  exec: Exec,
  exists: (p: string) => boolean
): Promise<string | null> {
  for (const p of [
    '/usr/local/share/dotnet/dotnet',
    '/opt/homebrew/bin/dotnet',
    join(home, '.dotnet', 'dotnet')
  ]) {
    if (!exists(p)) continue
    const r = await exec(p, ['--list-sdks'], {
      env: { PATH: '/usr/bin:/bin', HOME: home, DOTNET_NOLOGO: '1' }
    })
    if (r.code === 0 && hasDotnet10(r.stdout)) return p
  }
  return null
}

/** Heard while a kit installs: its new status. */
export type KitListener = (s: KitStatus) => void

export const isDownloadKit = (k: unknown): k is DownloadKit =>
  DOWNLOAD_KITS.includes(k as DownloadKit)

export interface ToolchainsOptions {
  /** The toolchains folder (userData/toolchains; a test's own folder in tests). */
  root: string
  home: string
  arch: Arch
  exec: Exec
  exists: (p: string) => boolean
  fetch: Fetch
  /** The Python that runs Python and SQL, and whether it is the app's own. */
  python: () => { path: string; own: boolean }
  onChange?: KitListener
}

/** Each kit's tools, found once and found again after an install or a removal. */
export class Toolchains {
  private readonly found = new Map<KitId, Promise<string | null>>()
  private readonly installing = new Map<DownloadKit, Promise<string | null>>()
  private readonly progress = new Map<DownloadKit, InstallStep>()
  private readonly errors = new Map<DownloadKit, string>()

  constructor(private readonly o: ToolchainsOptions) {
    clearPartials(o.root)
  }

  /** The program for a kit (Apple's developer folder for xcode), or null when it is missing. */
  locate(kit: KitId): Promise<string | null> {
    let p = this.found.get(kit)
    if (!p) {
      p = this.find(kit)
      this.found.set(kit, p)
    }
    return p
  }

  private async find(kit: KitId): Promise<string | null> {
    const { exec, exists, home, root } = this.o
    const own = (k: DownloadKit): string | null =>
      exists(kitProgram(root, k)) ? kitProgram(root, k) : null
    switch (kit) {
      case 'python':
        return this.o.python().path
      case 'node':
        return process.execPath
      case 'xcode':
        return findXcode(exec, exists)
      case 'rust':
        return (await findMacRust(home, exec, exists)) ?? own('rust')
      case 'java':
        return (await findMacJava(exec, exists)) ?? own('java')
      case 'dotnet':
        return (await findMacDotnet(home, exec, exists)) ?? own('dotnet')
    }
  }

  /** Whether the program found is the app's own download. */
  private isOwn(kit: DownloadKit, path: string | null): boolean {
    return path !== null && path.startsWith(kitDir(this.o.root, kit))
  }

  async status(kit: KitId): Promise<KitStatus> {
    if (isDownloadKit(kit)) {
      const own = this.o.exists(kitProgram(this.o.root, kit))
      if (this.installing.has(kit))
        return { kit, state: 'installing', own, progress: this.progress.get(kit) }
      const path = await this.locate(kit)
      const error = this.errors.get(kit)
      return {
        kit,
        state: path === null ? 'missing' : this.isOwn(kit, path) ? 'ready' : 'mac',
        own,
        ...(error ? { error } : {})
      }
    }
    if (kit === 'node') return { kit, state: 'ready', own: false }
    if (kit === 'python') return { kit, state: this.o.python().own ? 'ready' : 'mac', own: false }
    return { kit, state: (await this.locate(kit)) ? 'mac' : 'missing', own: false }
  }

  /**
   * Installs the app's own copy of a kit (once, however often it is asked) and returns its
   * program, or null when it failed (the error is in its status).
   */
  install(kit: DownloadKit): Promise<string | null> {
    const running = this.installing.get(kit)
    if (running) return running
    this.errors.delete(kit)
    const job = (async (): Promise<string | null> => {
      try {
        await installKit(kit, {
          root: this.o.root,
          arch: this.o.arch,
          fetch: this.o.fetch,
          onStep: (s) => {
            this.progress.set(kit, s)
            this.o.onChange?.({ kit, state: 'installing', own: false, progress: s })
          }
        })
        this.found.delete(kit)
        return await this.locate(kit)
      } catch (e) {
        this.errors.set(kit, e instanceof Error ? e.message : String(e))
        return null
      } finally {
        this.installing.delete(kit)
        this.progress.delete(kit)
      }
    })()
    this.installing.set(kit, job)
    this.o.onChange?.({ kit, state: 'installing', own: false })
    void job.then(async () => this.o.onChange?.(await this.status(kit)))
    return job
  }

  /** The kit's program, installing the app's own copy first when it is missing and can be. */
  async ensure(kit: KitId): Promise<string | null> {
    const path = await this.locate(kit)
    if (path || !isDownloadKit(kit)) return path
    return this.install(kit)
  }

  /** Removes the app's own copy (never the Mac's own). */
  async remove(kit: DownloadKit): Promise<KitStatus> {
    if (this.installing.has(kit)) return this.status(kit)
    removeKit(this.o.root, kit)
    this.found.delete(kit)
    this.errors.delete(kit)
    return this.status(kit)
  }

  /** Looks again, for kits added or taken away outside the app (Settings opening). */
  refresh(): void {
    this.found.clear()
  }

  /** Opens Apple's own installer window for its command line tools (only on his press). */
  async openAppleInstaller(): Promise<void> {
    if (await this.locate('xcode')) return
    await this.o.exec('/usr/bin/xcode-select', ['--install'])
    this.found.delete('xcode')
  }
}
