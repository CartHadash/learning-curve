import { generateKeyPairSync, sign } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { sha256Hex, updateMessage } from '../../src/core/update/release'
import { Updater, type UpdaterDeps } from '../../src/main/update/updater'
import type { UpdateState } from '../../src/shared/ipc'

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const KEY = Buffer.from(publicKey.export({ format: 'jwk' }).x as string, 'base64url').toString(
  'base64'
)
const DMG = Buffer.from('pretend this is a disk image')
const NAME = 'Learning-Curve-0.2.2-arm64.dmg'
const BASE = 'https://github.com/CartHadash/learning-curve/releases/download/v0.2.2'

const sigFor = (data: Buffer, key = privateKey): string =>
  sign(null, Buffer.from(updateMessage('0.2.2', NAME, sha256Hex(data))), key).toString('base64')

function release(digest = sha256Hex(DMG)): unknown {
  return {
    tag_name: 'v0.2.2',
    html_url: 'https://github.com/CartHadash/learning-curve/releases/tag/v0.2.2',
    assets: [
      {
        name: NAME,
        size: DMG.length,
        digest: `sha256:${digest}`,
        browser_download_url: `${BASE}/${NAME}`
      },
      { name: `${NAME}.sig`, size: 88, browser_download_url: `${BASE}/${NAME}.sig` }
    ]
  }
}

/** GitHub as the updater sees it: the API, then each file through a redirect to the asset host. */
function github(
  o: { json?: unknown; dmg?: Buffer; sig?: string; redirectTo?: string } = {}
): typeof fetch {
  return vi.fn(async (input: string | URL | Request) => {
    const url = String(input)
    if (url.includes('api.github.com')) return Response.json(o.json ?? release())
    if (url.startsWith(BASE))
      return new Response(null, {
        status: 302,
        headers: {
          location:
            (o.redirectTo ?? 'https://release-assets.githubusercontent.com/f/') +
            url.split('/').pop()
        }
      })
    if (url.endsWith('.sig')) return new Response(o.sig ?? sigFor(DMG))
    return new Response(new Uint8Array(o.dmg ?? DMG))
  }) as unknown as typeof fetch
}

function setUp(over: Partial<UpdaterDeps> = {}): {
  updater: Updater
  states: UpdateState[]
  d: UpdaterDeps
  apps: string
} {
  const root = mkdtempSync(join(tmpdir(), 'lc-updater-'))
  const apps = join(root, 'Applications')
  mkdirSync(join(apps, 'Learning Curve.app'), { recursive: true })
  const store = new Map<string, string>()
  const states: UpdateState[] = []
  const d: UpdaterDeps = {
    version: '0.2.1',
    arch: 'arm64',
    publicKey: KEY,
    bundle: join(apps, 'Learning Curve.app'),
    dir: join(root, 'updates'),
    settings: {
      get: (k) => store.get(k) ?? null,
      set: (k, v) => (v === null ? store.delete(k) : store.set(k, v))
    },
    fetch: github(),
    run: vi.fn(async (file: string, args: string[]) => {
      if (file.endsWith('ditto')) mkdirSync(args[1], { recursive: true })
      if (file.endsWith('plutil'))
        return args[1] === 'CFBundleIdentifier' ? 'app.learningcurve\n' : '0.2.2\n'
      return ''
    }),
    spawnDetached: vi.fn(),
    openPath: vi.fn(async () => ''),
    quit: vi.fn(),
    pid: 4242,
    send: (s) => states.push(s),
    ...over
  }
  return { updater: new Updater(d), states, d, apps }
}

describe('Updater', () => {
  it('offers a newer release, and nothing for the same or an older one', async () => {
    const a = setUp()
    await a.updater.check()
    expect(a.updater.current).toMatchObject({ step: 'available', version: '0.2.2' })
    const b = setUp({ version: '0.2.2' })
    await b.updater.check()
    expect(b.updater.current).toEqual({ step: 'none' })
  })

  it('checks nothing without a public key or with checks turned off', async () => {
    const a = setUp({ publicKey: '' })
    await a.updater.check()
    expect(a.d.fetch).not.toHaveBeenCalled()
    const b = setUp()
    b.updater.setChecks(false)
    await b.updater.check()
    expect(b.d.fetch).not.toHaveBeenCalled()
  })

  it('downloads, checks and stages his signed build, then swaps it in and quits', async () => {
    const { updater, states, d, apps } = setUp()
    await updater.check()
    await updater.install()
    expect(states.some((s) => s.step === 'downloading' && s.percent === 100)).toBe(true)
    expect(states.at(-1)).toEqual({ step: 'installing', version: '0.2.2' })
    const staged = join(apps, '.Learning Curve 0.2.2.app')
    expect(existsSync(staged)).toBe(true)
    expect(d.run).toHaveBeenCalledWith('/usr/bin/codesign', [
      '--verify',
      '--deep',
      '--strict',
      staged
    ])
    const [file, args] = (d.spawnDetached as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(file).toBe('/bin/sh')
    expect(args.slice(1, 4)).toEqual(['4242', join(apps, 'Learning Curve.app'), staged])
    expect(d.quit).toHaveBeenCalled()
  })

  it('refuses a build he did not sign, even when GitHub’s checksum matches', async () => {
    const stranger = generateKeyPairSync('ed25519').privateKey
    const { updater, d } = setUp({ fetch: github({ sig: sigFor(DMG, stranger) }) })
    await updater.check()
    await updater.install()
    expect(updater.current).toEqual({ step: 'failed', version: '0.2.2', reason: 'unsigned' })
    expect(d.run).not.toHaveBeenCalled()
    expect(d.quit).not.toHaveBeenCalled()
  })

  it('refuses a file that differs from what GitHub lists', async () => {
    const { updater, d } = setUp({
      fetch: github({ dmg: Buffer.from('something else entirely....') })
    })
    await updater.check()
    await updater.install()
    expect(updater.current).toMatchObject({ step: 'failed', reason: 'network' })
    expect(d.quit).not.toHaveBeenCalled()
  })

  it('a full disk says so, offers Retry, and leaves no download behind', async () => {
    const { updater, d } = setUp({
      run: vi.fn(async (file: string) => {
        if (file.endsWith('ditto'))
          throw new Error('Command failed: /usr/bin/ditto\nditto: No space left on device')
        return ''
      })
    })
    await updater.check()
    await updater.install()
    expect(updater.current).toEqual({ step: 'failed', version: '0.2.2', reason: 'disk' })
    expect(d.openPath).not.toHaveBeenCalled()
    expect(readdirSync(d.dir).filter((n) => n.startsWith('download-'))).toEqual([])
  })

  it('a refused download is removed, so Retry never piles up copies', async () => {
    const stranger = generateKeyPairSync('ed25519').privateKey
    const { updater, d } = setUp({ fetch: github({ sig: sigFor(DMG, stranger) }) })
    await updater.check()
    await updater.install()
    await updater.install()
    expect(updater.current).toMatchObject({ step: 'failed', reason: 'unsigned' })
    expect(readdirSync(d.dir).filter((n) => n.startsWith('download-'))).toEqual([])
  })

  it('never follows a redirect away from GitHub', async () => {
    const { updater, d } = setUp({ fetch: github({ redirectTo: 'https://example.com/' }) })
    await updater.check()
    await updater.install()
    expect(updater.current).toMatchObject({ step: 'failed', reason: 'network' })
    expect(d.quit).not.toHaveBeenCalled()
  })

  it('refuses a dmg holding another app than the one running', async () => {
    const { updater, d } = setUp({
      run: vi.fn(async (file: string, args: string[]) => {
        if (file.endsWith('ditto')) mkdirSync(args[1], { recursive: true })
        if (!file.endsWith('plutil')) return ''
        if (args[1] !== 'CFBundleIdentifier') return '0.2.2' // the right version, so only the id fails
        // The running app is Learning Curve; the dmg holds another app.
        return args.at(-1)?.includes('.Learning Curve 0.2.2.app')
          ? 'com.someone.else'
          : 'app.learningcurve'
      })
    })
    await updater.check()
    await updater.install()
    expect(updater.current).toMatchObject({ step: 'failed', reason: 'unsigned' })
    expect(d.spawnDetached).not.toHaveBeenCalled()
  })

  it('opens the dmg for a drag by hand when the app’s folder cannot be written', async () => {
    const { updater, d } = setUp({ bundle: null })
    await updater.check()
    await updater.install()
    expect(updater.current).toMatchObject({ step: 'failed', reason: 'manual' })
    const opened = (d.openPath as ReturnType<typeof vi.fn>).mock.calls[0][0] as string
    // Each download gets a fresh folder of its own inside the updates folder.
    expect(opened.startsWith(join(d.dir, 'download-'))).toBe(true)
    expect(opened.endsWith(`/${NAME}`)).toBe(true)
    // Kept: he still needs it to drag the app across.
    expect(existsSync(opened)).toBe(true)
    expect(d.quit).not.toHaveBeenCalled()
  })

  it('says "updated" once after a good swap, and clears old downloads', async () => {
    const { d } = setUp({ version: '0.2.2' })
    d.settings.set('update_installing', '0.2.2')
    mkdirSync(d.dir, { recursive: true })
    writeFileSync(join(d.dir, 'last-swap.txt'), 'ok\n')
    writeFileSync(join(d.dir, NAME), DMG)
    const updater = new Updater(d)
    await updater.start()
    updater.stop()
    expect(updater.current).toEqual({ step: 'installed', version: '0.2.2' })
    expect(readdirSync(d.dir)).toEqual([])
    expect(d.settings.get('update_installing')).toBeNull()
  })

  it('a check never takes away a failure he has not dismissed (0.3.1)', async () => {
    const { updater } = setUp({ bundle: null })
    await updater.check()
    await updater.install()
    await updater.check()
    expect(updater.current).toMatchObject({ step: 'failed', reason: 'manual' })
    updater.dismiss()
    await updater.check()
    expect(updater.current).toMatchObject({ step: 'available' })
  })

  it('Later keeps that version away for three days, and no longer', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const { updater } = setUp()
      await updater.check()
      updater.dismiss()
      await updater.check()
      expect(updater.current).toEqual({ step: 'none' })
      vi.setSystemTime(Date.now() + 3 * 24 * 3600_000 + 1)
      await updater.check()
      expect(updater.current).toMatchObject({ step: 'available', version: '0.2.2' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('an app that never quits stops saying "installing"', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const { updater } = setUp()
      await updater.check()
      await updater.install()
      expect(updater.current).toMatchObject({ step: 'installing' })
      await vi.advanceTimersByTimeAsync(70_000)
      vi.useRealTimers()
      await vi.waitFor(() =>
        expect(updater.current).toMatchObject({ step: 'failed', reason: 'manual' })
      )
    } finally {
      vi.useRealTimers()
    }
  })
})
