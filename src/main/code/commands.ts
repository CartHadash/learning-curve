/**
 * How each compiled or scripted language runs (code languages design 2026-12-15): the files a run
 * writes into its own empty folder, and the steps it takes there, each with its own time limit.
 * Plain data, so every language's command line is tested without running anything.
 */
import { dirname, join } from 'node:path'

/** One process a run starts. */
export interface Step {
  /** A program's path. */
  command: string
  args: string[]
  env: Record<string, string>
  timeoutMs: number
  /** Compile steps: their output is kept above the program's own. */
  compile?: boolean
  /** Folders besides the run's own that it may write into (its sandbox, code-runner.ts). */
  writable?: string[]
  /**
   * Folders its sandbox lets it read even where his private folders are (the app's own Node.js
   * and TypeScript sit in the project folder on his Desktop while the app is being developed).
   */
  readable?: string[]
}

export interface RunPlan {
  /** File name → contents, written into the run's folder. */
  files: Record<string, string>
  steps: Step[]
}

/** Where each language's tools are on this Mac, as found when Run is pressed. */
export interface Tools {
  /** Xcode or Apple's Command Line Tools are present (`xcode-select -p` said so). */
  xcode: boolean
  rustc?: string | null
  java?: string | null
  dotnet?: string | null
  /** The folder .NET keeps its caches in (the app's own, so a run never writes to his home). */
  dotnetHome?: string
  /** The first .NET run builds its caches, so it gets longer. */
  dotnetFirst?: boolean
  /** .NET's own build folder for single-file programs, which C# runs may write in. */
  dotnetRunfile?: string
  /** TypeScript's compiler (typescript/lib/typescript.js). */
  typescript?: string
  /** The Node.js program the app carries (resources/node/node), for JavaScript and TypeScript. */
  node?: string
  /** The time limit for running the program itself (LIMITS.run unless a test says otherwise). */
  runMs?: number
}

/** Time limits (ms): compiling, running, and the steps that do both. */
export const LIMITS = {
  run: 10_000,
  compile: 30_000,
  java: 30_000,
  dotnetBuild: 90_000,
  dotnetFirstBuild: 240_000
}

/** A short environment of its own: nothing of the app's or his shell's leaks in. */
export const baseEnv = (dir: string): Record<string, string> => ({
  PATH: '/usr/bin:/bin',
  HOME: dir,
  LANG: 'en_GB.UTF-8'
})

/**
 * TypeScript's check: the whole program type-checked strictly; any error is printed in tsc's own
 * form and stops the run, otherwise it is written out as JavaScript (main.mjs). Run in the app's
 * own Node.js with TypeScript's path as its first argument.
 */
export const TS_CHECK = String.raw`
const ts = require(process.argv[2])
const fs = require('fs')
const file = process.argv[3]
const options = {
  strict: true,
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  moduleDetection: ts.ModuleDetectionKind.Force,
  lib: ['lib.es2023.d.ts', 'lib.dom.d.ts'],
  types: [],
  skipLibCheck: true,
  noEmitOnError: true,
  newLine: ts.NewLineKind.LineFeed
}
const program = ts.createProgram([file, 'globals.d.ts'], options)
const diagnostics = ts.getPreEmitDiagnostics(program)
if (diagnostics.length) {
  process.stdout.write(
    ts.formatDiagnostics(diagnostics, {
      getCanonicalFileName: (f) => f,
      getCurrentDirectory: () => process.cwd(),
      getNewLine: () => '\n'
    })
  )
  process.exit(1)
}
program.emit(undefined, (name, text) => {
  if (name.endsWith('.js')) fs.writeFileSync('main.mjs', text)
})
`

/**
 * A script run in the Node.js the app carries, as a program like any other, so it is sandboxed
 * the same way (security review 2026-12-18). The sandbox lets it read Node.js's own folder, and
 * TypeScript's when the step loads it.
 */
const nodeStep = (
  node: string,
  script: string,
  args: string[],
  env: Record<string, string>,
  timeoutMs: number,
  opts: { compile?: boolean; typescript?: string } = {}
): Step => ({
  command: node,
  args: [script, ...args],
  env,
  timeoutMs,
  ...(opts.compile ? { compile: true } : {}),
  // typescript/lib/typescript.js: the whole package, lib.*.d.ts files included.
  readable: [dirname(node), ...(opts.typescript ? [dirname(dirname(opts.typescript))] : [])]
})

/** What TypeScript may assume exists when the code runs in Node.js. */
const TS_GLOBALS = 'declare const process: any\n'

/** A run plan, or the kit a language still needs before it can run. */
export function planRun(
  language: string,
  code: string,
  dir: string,
  tools: Tools
): RunPlan | { missing: 'xcode' | 'rust' | 'java' | 'dotnet' | 'typescript' | 'node' } | null {
  const env = baseEnv(dir)
  const runMs = tools.runMs ?? LIMITS.run
  const run: Step = { command: join(dir, 'main'), args: [], env, timeoutMs: runMs }
  switch (language) {
    case 'javascript':
      // Never anything but the app's own Node.js, inside the sandbox: without it, nothing runs.
      if (!tools.node) return { missing: 'node' }
      return {
        files: { 'main.js': code },
        steps: [nodeStep(tools.node, 'main.js', [], env, runMs)]
      }
    case 'typescript':
      if (!tools.typescript) return { missing: 'typescript' }
      if (!tools.node) return { missing: 'node' }
      return {
        files: { 'main.ts': code, 'check.cjs': TS_CHECK, 'globals.d.ts': TS_GLOBALS },
        steps: [
          nodeStep(tools.node, 'check.cjs', [tools.typescript, 'main.ts'], env, LIMITS.compile, {
            compile: true,
            typescript: tools.typescript
          }),
          nodeStep(tools.node, 'main.mjs', [], env, runMs)
        ]
      }
    case 'c':
    case 'cpp': {
      // The /usr/bin compilers are only ever started once xcode-select has found Apple's tools:
      // without them, they would open Apple's installer window unasked.
      if (!tools.xcode) return { missing: 'xcode' }
      const c = language === 'c'
      return {
        files: { [c ? 'main.c' : 'main.cpp']: code },
        steps: [
          {
            command: c ? '/usr/bin/clang' : '/usr/bin/clang++',
            args: [
              c ? '-std=c17' : '-std=c++20',
              '-Wall',
              '-Wextra',
              '-O0',
              c ? 'main.c' : 'main.cpp',
              '-o',
              'main',
              ...(c ? ['-lm'] : [])
            ],
            env,
            timeoutMs: LIMITS.compile,
            compile: true
          },
          run
        ]
      }
    }
    case 'rust':
      // rustc links with Apple's linker (/usr/bin/cc), so it needs Apple's tools as well.
      if (!tools.xcode) return { missing: 'xcode' }
      if (!tools.rustc) return { missing: 'rust' }
      return {
        files: { 'main.rs': code },
        steps: [
          {
            command: tools.rustc,
            args: ['--edition', '2021', '-C', 'debuginfo=0', 'main.rs', '-o', 'main'],
            env,
            timeoutMs: LIMITS.compile,
            compile: true
          },
          run
        ]
      }
    case 'java':
      if (!tools.java) return { missing: 'java' }
      // Java 11+ compiles and runs a single source file in one go.
      return {
        files: { 'Main.java': code },
        steps: [
          {
            command: tools.java,
            args: [
              '-Dfile.encoding=UTF-8',
              '-Dstdout.encoding=UTF-8',
              '-Dstderr.encoding=UTF-8',
              '-XX:+UseSerialGC',
              '-XX:TieredStopAtLevel=1',
              // No performance-data file in the Mac's temporary folder: the sandbox refuses it.
              '-XX:-UsePerfData',
              'Main.java'
            ],
            env,
            timeoutMs: LIMITS.java
          }
        ]
      }
    case 'csharp': {
      if (!tools.dotnet) return { missing: 'dotnet' }
      const home = tools.dotnetHome ?? dir
      const dotnetEnv = {
        ...env,
        DOTNET_ROOT: join(tools.dotnet, '..'),
        DOTNET_CLI_HOME: home,
        NUGET_PACKAGES: join(home, 'nuget'),
        DOTNET_NOLOGO: '1',
        DOTNET_CLI_TELEMETRY_OPTOUT: '1',
        DOTNET_SKIP_FIRST_TIME_EXPERIENCE: '1',
        DOTNET_GENERATE_ASPNET_CERTIFICATE: 'false',
        DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE: '1',
        // No build servers left running after the run.
        DOTNET_CLI_USE_MSBUILD_SERVER: '0',
        MSBUILDDISABLENODEREUSE: '1',
        UseSharedCompilation: 'false'
      }
      // .NET 10 builds and runs a single file (a "file-based app"): built first, then run.
      return {
        files: { 'main.cs': code },
        steps: [
          {
            command: tools.dotnet,
            // No package audit: it looks online, which the sandbox refuses, and printed a warning
            // above his output. A single file uses no packages to audit.
            args: [
              'build',
              'main.cs',
              '-nologo',
              '-v',
              'q',
              '-clp:NoSummary',
              '-p:NuGetAudit=false'
            ],
            env: dotnetEnv,
            timeoutMs: tools.dotnetFirst ? LIMITS.dotnetFirstBuild : LIMITS.dotnetBuild,
            compile: true,
            writable: tools.dotnetRunfile ? [home, tools.dotnetRunfile] : [home]
          },
          {
            command: tools.dotnet,
            args: ['run', '--no-build', 'main.cs'],
            env: dotnetEnv,
            timeoutMs: runMs,
            writable: tools.dotnetRunfile ? [home, tools.dotnetRunfile] : [home]
          }
        ]
      }
    }
    default:
      return null
  }
}
