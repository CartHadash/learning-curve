/**
 * Save as folder (12-16 design, "The end"): a finished code project written to a folder he picks,
 * with a short README on running it with the real tools. Never into a folder that already holds
 * something, unless he said yes to that.
 */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { languageOf } from '../../core/code/languages'
import { tMain } from '../language/i18n'
import { checkProjectPath, foldPath } from '../db/project-repo'

/** The tool each language needs, and the commands that build and run the project in its folder. */
const HOW: Record<string, { tool: string; commands: string[] }> = {
  python: { tool: 'Python 3 (python.org)', commands: ['python3 main.py'] },
  javascript: { tool: 'Node.js (nodejs.org)', commands: ['node main.js'] },
  typescript: { tool: 'Node.js (nodejs.org)', commands: ['npx tsx main.ts'] },
  c: {
    tool: 'clang (xcode-select --install)',
    commands: ['cc -std=c17 -Wall *.c -o program -lm', './program']
  },
  cpp: {
    tool: 'clang++ (xcode-select --install)',
    commands: ['c++ -std=c++20 -Wall *.cpp -o program', './program']
  },
  rust: { tool: 'Rust (rustup.rs)', commands: ['rustc main.rs -o program', './program'] },
  java: {
    tool: 'JDK 11+ (adoptium.net)',
    commands: ['javac -d classes *.java', 'java -cp classes Main']
  },
  csharp: { tool: '.NET 10 SDK (dot.net)', commands: ['dotnet run'] }
}

/** A path as a shell takes it: quoted only when it holds something the shell would read. */
const quoted = (p: string): string =>
  /^[\w./-]+$/.test(p) && !p.startsWith('-') ? p : `'./${p.replaceAll("'", "'\\''")}'`

/**
 * The commands for these files. C, C++ and Java build with `*.c` and the like while every source
 * is at the top; once some are in folders, which `*` misses, each is named (the app builds all).
 */
function commandsFor(language: string, paths: string[]): string[] {
  const how = HOW[language].commands
  const kind = { c: /\.c$/, cpp: /\.(cpp|cc|cxx)$/, java: /\.java$/ }[language]
  if (!kind) return how
  const star = { c: '*.c', cpp: '*.cpp', java: '*.java' }[language]!
  const sources = paths.filter((p) => kind.test(p)).sort()
  if (sources.every((p) => !p.includes('/') && p.endsWith(star.slice(1)))) return how
  const include = language === 'java' ? '' : '-I. '
  return how.map((c) => c.replace(star, () => include + sources.map(quoted).join(' ')))
}

/** The .NET project file C# needs to build with `dotnet run`. */
const CSPROJ = `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net10.0</TargetFramework>
    <ImplicitUsings>enable</ImplicitUsings>
    <Nullable>enable</Nullable>
  </PropertyGroup>
</Project>
`

/** A folder with nothing in it but the Mac's own hidden files (.DS_Store), or none at all. */
export function folderIsEmpty(dir: string): boolean {
  if (!existsSync(dir)) return true
  return readdirSync(dir).every((n) => n === '.DS_Store' || n === '.localized')
}

/** The README he gets with the project, in the app's language. */
export function projectReadme(language: string, title: string, paths: string[] = []): string {
  const how = HOW[language]
  const label = languageOf(language).label
  const lines = [`# ${title}`, '', tMain('main.data.project.readme.made', { language: label }), '']
  if (how) {
    lines.push(
      `## ${tMain('main.data.project.readme.how')}`,
      '',
      tMain('main.data.project.readme.needs', { tool: how.tool }),
      '',
      tMain('main.data.project.readme.in_folder'),
      '',
      '```sh',
      ...commandsFor(language, paths),
      '```',
      ''
    )
  }
  return lines.join('\n')
}

/**
 * Writes the project's files and its README (and for C#, a project file) into `dir`. A file of
 * his own named like the README keeps its name; the README then goes in HOW-TO-RUN.md, or in
 * HOW-TO-RUN-2.md and so on when he has that too.
 */
export function writeProjectFolder(
  dir: string,
  files: Array<{ path: string; content: string }>,
  language: string,
  title: string
): string[] {
  const out = new Map(files.map((f) => [checkProjectPath(f.path), f.content]))
  // The Mac's disk treats README.md and readme.md as one file, so compare without case.
  const taken = new Set([...out.keys()].map(foldPath))
  let readme = 'README.md'
  for (let n = 1; taken.has(foldPath(readme)); n++)
    readme = n === 1 ? 'HOW-TO-RUN.md' : `HOW-TO-RUN-${n}.md`
  out.set(readme, projectReadme(language, title, [...out.keys()]))
  if (language === 'csharp' && ![...out.keys()].some((p) => p.endsWith('.csproj')))
    out.set('project.csproj', CSPROJ)
  for (const [path, content] of out) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
  return [...out.keys()]
}
