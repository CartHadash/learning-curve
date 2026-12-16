import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  Toolchains,
  findMacDotnet,
  findMacJava,
  findMacRust,
  findXcode,
  hasDotnet10,
  javaMajor,
  type Exec,
  type ExecResult
} from '../../src/main/code/toolchains'
import { CodeRunner } from '../../src/main/code/code-runner'

/** A fake exec that records every program started, answering from a table. */
function fakeExec(answers: Record<string, ExecResult>): { exec: Exec; calls: string[] } {
  const calls: string[] = []
  const exec: Exec = async (command, args) => {
    const key = [command, ...args].join(' ')
    calls.push(key)
    return answers[key] ?? { code: 1, stdout: '', stderr: 'not found' }
  }
  return { exec, calls }
}
const ok = (stdout: string, stderr = ''): ExecResult => ({ code: 0, stdout, stderr })

describe('Apple tools for C, C++ and Rust', () => {
  it('finds the developer folder xcode-select names', async () => {
    const { exec } = fakeExec({
      '/usr/bin/xcode-select -p': ok('/Applications/Xcode.app/Contents/Developer\n')
    })
    expect(await findXcode(exec, () => true)).toBe('/Applications/Xcode.app/Contents/Developer')
  })

  it('never starts a /usr/bin compiler stand-in when xcode-select -p fails', async () => {
    const { exec, calls } = fakeExec({})
    expect(await findXcode(exec, () => true)).toBeNull()
    expect(calls).toEqual(['/usr/bin/xcode-select -p'])

    // A C, C++ or Rust run then stops at one plain line, without starting clang, cc or xcrun.
    const root = mkdtempSync(join(tmpdir(), 'lc-tc-'))
    try {
      const kits = new Toolchains({
        root,
        home: '/nowhere',
        arch: 'arm64',
        exec,
        exists: () => false,
        fetch: async () => {
          throw new Error('no downloads in this test')
        },
        python: () => ({ path: '/usr/bin/python3', own: false })
      })
      const runner = new CodeRunner({ python: () => '/usr/bin/python3', kits, tmp: root })
      for (const language of ['c', 'cpp', 'rust']) {
        const r = await runner.run({ language, code: 'int main(void) { return 0; }' })
        expect(r).toMatchObject({ ok: false, missing: true })
        expect(r.output).toMatch(/Apple's command line tools/)
      }
      expect(calls.every((c) => c === '/usr/bin/xcode-select -p')).toBe(true)
      expect(await kits.status('xcode')).toMatchObject({ state: 'missing', own: false })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it("opens Apple's installer only when asked, and not when the tools are there", async () => {
    const { exec, calls } = fakeExec({
      '/usr/bin/xcode-select -p': ok('/Library/Developer/CommandLineTools')
    })
    const kits = new Toolchains({
      root: '/nowhere/toolchains',
      home: '/nowhere',
      arch: 'arm64',
      exec,
      exists: (p) => p === '/Library/Developer/CommandLineTools',
      fetch: async () => new Response(),
      python: () => ({ path: '/usr/bin/python3', own: false })
    })
    await kits.status('xcode')
    await kits.openAppleInstaller()
    expect(calls).not.toContain('/usr/bin/xcode-select --install')
  })
})

describe("the Mac's own kits", () => {
  it('Rust: the real compiler behind rustup, run on its own', async () => {
    const { exec } = fakeExec({
      '/Users/me/.cargo/bin/rustc --print sysroot': ok('/Users/me/.rustup/toolchains/stable\n')
    })
    const exists = (p: string): boolean =>
      ['/Users/me/.cargo/bin/rustc', '/Users/me/.rustup/toolchains/stable/bin/rustc'].includes(p)
    expect(await findMacRust('/Users/me', exec, exists)).toBe(
      '/Users/me/.rustup/toolchains/stable/bin/rustc'
    )
    expect(await findMacRust('/Users/me', exec, () => false)).toBeNull()
  })

  it("Java: a JDK of 11 or later, never the old Java 8 plug-in or macOS's stand-in", async () => {
    expect(javaMajor('java version "1.8.0_491"')).toBe(8)
    expect(javaMajor('openjdk version "21.0.5" 2024-10-15')).toBe(21)
    expect(javaMajor('nonsense')).toBeNull()
    const plugin = '/Library/Internet Plug-Ins/JavaAppletPlugin.plugin/Contents/Home'
    const old = fakeExec({
      '/usr/libexec/java_home -v 11+': ok(`${plugin}\n`),
      [`${plugin}/bin/java -version`]: ok('', 'java version "1.8.0_491"')
    })
    expect(await findMacJava(old.exec, (p) => p.startsWith(plugin))).toBeNull()
    const jdk = '/Library/Java/JavaVirtualMachines/temurin-21.jdk/Contents/Home'
    const good = fakeExec({
      '/usr/libexec/java_home -v 11+': ok(`${jdk}\n`),
      [`${jdk}/bin/java -version`]: ok('', 'openjdk version "21.0.5"')
    })
    expect(await findMacJava(good.exec, (p) => p.startsWith(jdk))).toBe(`${jdk}/bin/java`)
    expect(good.calls.some((c) => c.startsWith('/usr/bin/java'))).toBe(false)
  })

  it('.NET: only a dotnet with a .NET 10 SDK', async () => {
    expect(hasDotnet10('8.0.318 [/usr/local/share/dotnet/sdk]')).toBe(false)
    expect(hasDotnet10('8.0.318 [x]\n10.0.100 [y]')).toBe(true)
    const { exec } = fakeExec({
      '/usr/local/share/dotnet/dotnet --list-sdks': ok('8.0.318 [/usr/local/share/dotnet/sdk]\n')
    })
    expect(await findMacDotnet('/Users/me', exec, (p) => p.startsWith('/usr/local'))).toBeNull()
  })
})

describe('Toolchains', () => {
  let root: string
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('installs a missing kit once however often it is asked, and reports a failure in its status', async () => {
    root = mkdtempSync(join(tmpdir(), 'lc-tc-'))
    let fetches = 0
    const events: string[] = []
    const kits = new Toolchains({
      root,
      home: '/nowhere',
      arch: 'arm64',
      exec: fakeExec({}).exec,
      exists: () => false,
      fetch: async () => {
        fetches++
        return new Response('down', { status: 503 })
      },
      python: () => ({ path: '/usr/bin/python3', own: false }),
      onChange: (s) => events.push(s.state)
    })
    const [a, b] = await Promise.all([kits.ensure('java'), kits.ensure('java')])
    expect(a).toBeNull()
    expect(b).toBeNull()
    expect(fetches).toBe(1)
    const status = await kits.status('java')
    expect(status).toMatchObject({ kit: 'java', state: 'missing', own: false })
    expect(status.error).toMatch(/503/)
    expect(events[0]).toBe('installing')
    expect(await kits.status('node')).toMatchObject({ state: 'ready' })
    expect(await kits.status('python')).toMatchObject({ state: 'mac' })
  })
})
