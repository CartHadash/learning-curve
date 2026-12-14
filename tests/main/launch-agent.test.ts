import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  agentFor,
  install,
  plist,
  removeOldLabelAgents,
  removeStaleAgents,
  uninstall
} from '../../src/main/brief/launch-agent'

let dir: string
let calls: string[][]
const run = async (args: string[]): Promise<void> => {
  calls.push(args)
}
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'lc-agents-'))
  calls = []
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('launch agent', () => {
  it('plist runs the app with --brief at the set time', () => {
    const xml = plist('com.example.brief', ['/Apps/Learning Curve', '--brief & more'], 7, 30)
    expect(xml).toContain('<string>com.example.brief</string>')
    expect(xml).toContain('<string>/Apps/Learning Curve</string>')
    expect(xml).toContain('<string>--brief &amp; more</string>')
    expect(xml).toMatch(/<key>Hour<\/key>\s*<integer>7<\/integer>/)
    expect(xml).toMatch(/<key>Minute<\/key>\s*<integer>30<\/integer>/)
  })

  it('install writes and loads it; uninstall unloads and removes it', async () => {
    const o = {
      dir,
      label: 'com.example.brief',
      args: ['/x', '--brief'],
      hour: 7,
      minute: 30,
      uid: 501,
      run
    }
    await install(o)
    const file = join(dir, 'com.example.brief.plist')
    expect(readFileSync(file, 'utf8')).toContain('--brief')
    expect(calls).toEqual([
      ['bootout', 'gui/501/com.example.brief'],
      ['bootstrap', 'gui/501', file]
    ])
    calls = []
    await uninstall(o)
    expect(existsSync(file)).toBe(false)
    expect(calls).toEqual([['bootout', 'gui/501/com.example.brief']])
  })
  it('each data folder gets its own job, which names that folder', () => {
    const home = '/Users/x/Library/Application Support/Learning Curve'
    const real = agentFor({
      dataDir: home,
      defaultDataDir: home,
      packaged: true,
      execPath: '/Applications/LC.app/Contents/MacOS/LC',
      appPath: '/ignored'
    })
    expect(real.label).toBe('app.learningcurve.brief')
    expect(real.args).toEqual([
      '/Applications/LC.app/Contents/MacOS/LC',
      `--user-data-dir=${home}`,
      '--brief'
    ])
    const test = agentFor({
      dataDir: '/tmp/throwaway',
      defaultDataDir: home,
      packaged: false,
      execPath: '/e/Electron',
      appPath: '/proj'
    })
    expect(test.label).toMatch(/^app\.learningcurve\.brief\.[0-9a-f]{8}$/)
    expect(test.args).toEqual(['/e/Electron', '/proj', '--user-data-dir=/tmp/throwaway', '--brief'])
    // The development app, even on the usual folder, never takes the real app's job.
    const dev = agentFor({
      dataDir: home,
      defaultDataDir: home,
      packaged: false,
      execPath: '/e/Electron',
      appPath: '/proj'
    })
    expect(dev.label).not.toBe('app.learningcurve.brief')
  })
  it('install leaves a job that is already loaded as written, and retries a failed load once', async () => {
    const o = {
      dir,
      label: 'com.example.brief',
      args: ['/x', '--brief'],
      hour: 7,
      minute: 30,
      uid: 501,
      run
    }
    await install(o)
    calls = []
    await install({ ...o, loaded: async () => true })
    expect(calls).toEqual([])
    let fails = 1
    calls = []
    await install({
      ...o,
      minute: 45,
      run: async (args) => {
        calls.push(args)
        if (args[0] === 'bootstrap' && fails-- > 0) throw new Error('Input/output error')
      },
      wait: async () => undefined
    })
    expect(calls.filter((c) => c[0] === 'bootstrap')).toHaveLength(2)
  })

  it('removes jobs whose data folder no longer exists, and only those', async () => {
    const agents = mkdtempSync(join(tmpdir(), 'lc-agents-'))
    const kept = mkdtempSync(join(tmpdir(), 'lc-data-'))
    const write = (label: string, data: string): void =>
      writeFileSync(
        join(agents, `${label}.plist`),
        plist(label, ['/e/Electron', '/proj', `--user-data-dir=${data}`, '--brief'], 7, 30)
      )
    write('app.learningcurve.brief.aaaaaaaa', kept)
    write('app.learningcurve.brief.bbbbbbbb', join(tmpdir(), 'lc-gone-test-folder'))
    writeFileSync(join(agents, 'com.example.other.plist'), 'not ours')
    const calls: string[][] = []
    const removed = await removeStaleAgents({
      dir: agents,
      uid: 501,
      run: async (a) => void calls.push(a)
    })
    expect(removed).toEqual(['app.learningcurve.brief.bbbbbbbb'])
    expect(existsSync(join(agents, 'app.learningcurve.brief.aaaaaaaa.plist'))).toBe(true)
    expect(existsSync(join(agents, 'app.learningcurve.brief.bbbbbbbb.plist'))).toBe(false)
    expect(existsSync(join(agents, 'com.example.other.plist'))).toBe(true)
    expect(calls).toEqual([['bootout', 'gui/501/app.learningcurve.brief.bbbbbbbb']])
    rmSync(agents, { recursive: true, force: true })
    rmSync(kept, { recursive: true, force: true })
  })
})

describe('old app id', () => {
  it('replaces brief jobs under the old label in a fake LaunchAgents folder', async () => {
    const home = mkdtempSync(join(tmpdir(), 'lc-home-'))
    const agents = join(home, 'Library', 'LaunchAgents')
    mkdirSync(agents, { recursive: true })
    const old = 'com.example.learningcurve.brief'
    writeFileSync(join(agents, `${old}.plist`), plist(old, ['/x', '--brief'], 7, 30))
    writeFileSync(join(agents, `${old}.abcdef12.plist`), plist(old, ['/x', '--brief'], 7, 30))
    writeFileSync(join(agents, 'app.learningcurve.brief.plist'), 'current')
    writeFileSync(join(agents, 'com.example.other.plist'), 'not ours')
    const calls: string[][] = []
    const removed = await removeOldLabelAgents({
      dir: agents,
      uid: 501,
      run: async (a) => void calls.push(a)
    })
    expect(removed.sort()).toEqual([old, `${old}.abcdef12`])
    expect(existsSync(join(agents, `${old}.plist`))).toBe(false)
    expect(existsSync(join(agents, `${old}.abcdef12.plist`))).toBe(false)
    expect(existsSync(join(agents, 'app.learningcurve.brief.plist'))).toBe(true)
    expect(existsSync(join(agents, 'com.example.other.plist'))).toBe(true)
    expect(calls).toContainEqual(['bootout', `gui/501/${old}`])
    // Then the job under the new label is installed the usual way.
    calls.length = 0
    await install({
      dir: agents,
      label: 'app.learningcurve.brief',
      args: ['/x', '--brief'],
      hour: 7,
      minute: 30,
      uid: 501,
      run: async (a) => void calls.push(a)
    })
    expect(readFileSync(join(agents, 'app.learningcurve.brief.plist'), 'utf8')).toContain(
      '<string>app.learningcurve.brief</string>'
    )
    expect(calls.map((c) => c[0])).toEqual(['bootout', 'bootstrap'])
    rmSync(home, { recursive: true, force: true })
  })
  it('finds nothing in a missing folder', async () => {
    expect(
      await removeOldLabelAgents({ dir: join(tmpdir(), 'lc-no-such-dir'), uid: 501, run })
    ).toEqual([])
  })
})
