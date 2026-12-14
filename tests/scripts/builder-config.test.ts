import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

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

  it('never packs a log file (a log still being written shifts every file after it)', () => {
    expect(text).toContain("  - '!**/*.log'")
  })
})
