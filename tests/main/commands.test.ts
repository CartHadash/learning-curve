import { describe, expect, it } from 'vitest'
import { LIMITS, planRun, type RunPlan, type Tools } from '../../src/main/code/commands'

const DIR = '/private/tmp/lc-run-x'
const all: Tools = {
  xcode: true,
  rustc: '/kits/rust/bin/rustc',
  java: '/kits/java/Contents/Home/bin/java',
  dotnet: '/kits/dotnet/dotnet',
  dotnetHome: '/kits/dotnet-home',
  typescript: '/app/node_modules/typescript/lib/typescript.js',
  node: '/app/resources/node/node'
}
const plan = (language: string, tools: Tools = all): RunPlan => {
  const p = planRun(language, 'code', DIR, tools)
  if (!p || 'missing' in p) throw new Error(`no plan for ${language}`)
  return p
}

describe("each language's command lines", () => {
  it('C: clang compiles main.c, then the program runs', () => {
    const p = plan('c')
    expect(Object.keys(p.files)).toEqual(['main.c'])
    expect(p.steps.map((s) => [s.command, s.args])).toEqual([
      ['/usr/bin/clang', ['-std=c17', '-Wall', '-Wextra', '-O0', 'main.c', '-o', 'main', '-lm']],
      [`${DIR}/main`, []]
    ])
    expect(p.steps[0]).toMatchObject({ compile: true, timeoutMs: LIMITS.compile })
    expect(p.steps[1].timeoutMs).toBe(LIMITS.run)
  })

  it('C++: clang++ with C++20', () => {
    const p = plan('cpp')
    expect(Object.keys(p.files)).toEqual(['main.cpp'])
    expect(p.steps[0].command).toBe('/usr/bin/clang++')
    expect(p.steps[0].args).toContain('-std=c++20')
  })

  it('Rust: the rustc found, edition 2021', () => {
    const p = plan('rust')
    expect(Object.keys(p.files)).toEqual(['main.rs'])
    expect(p.steps[0].command).toBe('/kits/rust/bin/rustc')
    expect(p.steps[0].args).toEqual([
      '--edition',
      '2021',
      '-C',
      'debuginfo=0',
      'main.rs',
      '-o',
      'main'
    ])
    expect(p.steps[1].command).toBe(`${DIR}/main`)
  })

  it('Java: one source file, compiled and run in one go', () => {
    const p = plan('java')
    expect(Object.keys(p.files)).toEqual(['Main.java'])
    expect(p.steps).toHaveLength(1)
    expect(p.steps[0].command).toBe(all.java)
    expect(p.steps[0].args.at(-1)).toBe('Main.java')
    expect(p.steps[0].timeoutMs).toBe(LIMITS.java)
  })

  it('C#: a .NET file-based app, built then run, with its caches in the app', () => {
    const p = plan('csharp')
    expect(Object.keys(p.files)).toEqual(['main.cs'])
    expect(p.steps.map((s) => s.args.slice(0, 2))).toEqual([
      ['build', 'main.cs'],
      ['run', '--no-build']
    ])
    expect(p.steps[0].env).toMatchObject({
      DOTNET_CLI_HOME: '/kits/dotnet-home',
      NUGET_PACKAGES: '/kits/dotnet-home/nuget',
      DOTNET_ROOT: '/kits/dotnet',
      DOTNET_CLI_TELEMETRY_OPTOUT: '1'
    })
    // Its sandbox lets it write its caches there, and nowhere else outside the run.
    expect(p.steps.map((s) => s.writable)).toEqual([['/kits/dotnet-home'], ['/kits/dotnet-home']])
    expect(p.steps[0].timeoutMs).toBe(LIMITS.dotnetBuild)
    expect(plan('csharp', { ...all, dotnetFirst: true }).steps[0].timeoutMs).toBe(
      LIMITS.dotnetFirstBuild
    )
  })

  it("JavaScript: main.js in the app's own Node.js, a program like any other", () => {
    const p = plan('javascript')
    expect(p.files).toEqual({ 'main.js': 'code' })
    expect(p.steps).toEqual([
      {
        command: '/app/resources/node/node',
        args: ['main.js'],
        env: { PATH: '/usr/bin:/bin', HOME: DIR, LANG: 'en_GB.UTF-8' },
        timeoutMs: LIMITS.run,
        // Its sandbox may read Node.js's own folder, wherever the app is.
        readable: ['/app/resources/node']
      }
    ])
  })

  it('TypeScript: type-checked first, then run as JavaScript', () => {
    const p = plan('typescript')
    expect(Object.keys(p.files).sort()).toEqual(['check.cjs', 'globals.d.ts', 'main.ts'])
    expect(p.steps.map((s) => [s.command, s.args, s.compile, s.readable])).toEqual([
      [
        all.node,
        ['check.cjs', all.typescript, 'main.ts'],
        true,
        ['/app/resources/node', '/app/node_modules/typescript']
      ],
      [all.node, ['main.mjs'], undefined, ['/app/resources/node']]
    ])
    expect(p.steps[0].timeoutMs).toBe(LIMITS.compile)
  })

  it("every step gets a short environment of its own, never his shell's", () => {
    for (const l of ['c', 'cpp', 'rust', 'java', 'csharp', 'javascript', 'typescript'])
      for (const s of plan(l).steps) {
        expect(s.env.PATH).toBe('/usr/bin:/bin')
        expect(s.env.HOME).toBe(DIR)
      }
  })

  it('a test can shorten the run limit', () => {
    expect(plan('c', { ...all, runMs: 500 }).steps[1].timeoutMs).toBe(500)
  })

  it('names the kit a language still needs', () => {
    expect(planRun('c', '', DIR, { xcode: false })).toEqual({ missing: 'xcode' })
    // Rust links with Apple's linker: Apple's tools are asked for first.
    expect(planRun('rust', '', DIR, { xcode: false })).toEqual({ missing: 'xcode' })
    expect(planRun('rust', '', DIR, { xcode: true })).toEqual({ missing: 'rust' })
    expect(planRun('java', '', DIR, { xcode: false })).toEqual({ missing: 'java' })
    expect(planRun('csharp', '', DIR, { xcode: false })).toEqual({ missing: 'dotnet' })
    expect(planRun('typescript', '', DIR, { xcode: false })).toEqual({ missing: 'typescript' })
    // Without the app's own Node.js, JavaScript and TypeScript never run (in any other Node.js).
    const noNode = { ...all, node: undefined }
    expect(planRun('javascript', '', DIR, noNode)).toEqual({ missing: 'node' })
    expect(planRun('typescript', '', DIR, noNode)).toEqual({ missing: 'node' })
    expect(planRun('git', '', DIR, all)).toBeNull()
  })
})
