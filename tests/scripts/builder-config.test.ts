import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { strayFiles } from '../../scripts/after-pack.cjs'

describe('electron-builder config', () => {
  const text = readFileSync('electron-builder.yml', 'utf8')

  it('unpacks the codex program so it can run', () => {
    expect(text).toContain('  - node_modules/@openai/codex*/**')
  })

  it('carries no Claude Code: the app runs the one installed on the Mac', () => {
    expect(text).toContain("  - '!node_modules/@anthropic-ai/claude-agent-sdk-*/**'")
    expect(text).not.toContain('  - node_modules/@anthropic-ai/claude-agent-sdk*/**')
  })

  it("leaves every other platform's codex program out of the app", () => {
    for (const other of ['darwin-x64', 'linux-x64', 'linux-arm64', 'win32-x64', 'win32-arm64'])
      expect(text).toContain(`'!node_modules/@openai/codex-${other}/**'`)
  })

  it('names what goes in the app, so working files in the repo never ship', () => {
    const files = text.slice(text.indexOf('files:\n'), text.indexOf('asarUnpack:'))
    const packed = [...files.matchAll(/^ {2}- (.+)$/gm)].map((m) => m[1])
    expect(packed.filter((p) => !p.startsWith("'!"))).toEqual([
      'out/**',
      'resources/**',
      'LICENSE',
      'NOTICE'
    ])
  })

  it('stops a build that holds anything else', () => {
    const own = ['/LICENSE', '/node_modules/x/index.js', '/out/main/index.js', '/package.json']
    expect(strayFiles(own)).toEqual([])
    expect(strayFiles([...own, '/scripts/a.mjs', '/scripts/b.mjs', '/.claude/x'])).toEqual([
      '.claude',
      'scripts'
    ])
  })

  it("brings TypeScript's own lib.*.d.ts files, which the default filter leaves out", () => {
    expect(text).toContain('  - from: node_modules/typescript/lib')
    expect(text).toContain('    to: app.asar.unpacked/node_modules/typescript/lib')
  })
})
