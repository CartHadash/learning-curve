/**
 * In-app updates (docs/plans/2026-12-17-updater.md): looks for a newer release on GitHub, and on
 * his word downloads it, checks it is his signed build, swaps it in and restarts the app.
 * Everything outside this file (network, disk tools, quitting) comes in through UpdaterDeps, so
 * the whole flow is tested with fakes.
 */
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import {
  access,
  constants,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile
} from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { UpdateState } from '../../shared/ipc'
import {
  allowedHost,
  isNewer,
  readRelease,
  RELEASES_API,
  signedByHim,
  updateMessage,
  type ReleaseFile,
  type Update
} from '../../core/update/release'
import { readSwapLog, SWAP_SCRIPT } from '../../core/update/swap-script'

const DAY = 24 * 60 * 60 * 1000
const FIRST_CHECK = 10_000
/** A download that sends nothing for this long is given up. */
const IDLE = 60_000
const ASK_TIMEOUT = 30_000
/** A signature is 88 characters; anything much larger isn't one. */
const MAX_SIG = 1024
/** The bundle id every Learning Curve build carries (electron-builder.yml). */

export interface UpdaterDeps {
  version: string
  arch: string
  /** The public key the release must be signed with (public-key.ts); '' turns updates off. */
  publicKey: string
  /** The running app's bundle (…/Learning Curve.app), or null when it can't be updated in place. */
  bundle: string | null
  /** Where downloads and the swap's log go (userData/updates). */
  dir: string
  settings: { get(key: string): string | null; set(key: string, value: string | null): void }
  /** Only fetch from GitHub; `feed` replaces the releases address (LC_UPDATE_FEED, for testing). */
  fetch: typeof fetch
  feed?: string
  /** Runs a program and resolves with its output (hdiutil, ditto, codesign, plutil). */
  run: (file: string, args: string[]) => Promise<string>
  /** Starts the swap script detached, so it outlives the app. */
  spawnDetached: (file: string, args: string[]) => void
  openPath: (path: string) => Promise<string>
  quit: () => void
  pid: number
  send: (state: UpdateState) => void
}

/** "Later" keeps an offer away for three days. */
const SNOOZE = 3 * 24 * 60 * 60 * 1000
/** The swap script waits a minute for the app to quit, then opens the dmg; a little after that. */
const QUIT_LIMIT = 65_000

class UpdateError extends Error {
  constructor(readonly reason: 'network' | 'unsigned' | 'manual' | 'disk') {
    super(reason)
  }
}

/** The Mac ran out of room: a write said so, or a command (ditto, hdiutil) printed it. */
function diskFull(e: unknown): boolean {
  const code = (e as { code?: unknown } | null)?.code
  return (
    code === 'ENOSPC' ||
    code === 'EDQUOT' ||
    (e instanceof Error && /no space left on device/i.test(e.message))
  )
}

export class Updater {
  private state: UpdateState = { step: 'none' }
  private offer: Update | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private first: ReturnType<typeof setTimeout> | null = null
  private busy = false

  constructor(private readonly d: UpdaterDeps) {}

  get current(): UpdateState {
    return this.state
  }

  get checksOn(): boolean {
    return this.d.settings.get('update_checks') !== 'off'
  }

  setChecks(on: boolean): boolean {
    this.d.settings.set('update_checks', on ? null : 'off')
    if (!on) {
      this.stop()
      if (this.state.step === 'available') this.set({ step: 'none' })
    } else this.start()
    return this.checksOn
  }

  /** Reads what the last swap did, then checks soon after start and once a day. */
  async start(): Promise<void> {
    if (!this.d.publicKey || this.timer) return
    await this.readLastSwap()
    // A dmg is kept only while he may still need it to drag the app across by hand.
    if (this.state.step !== 'failed') await this.removeDownloads()
    if (!this.checksOn) return
    const check = (): void => void this.check().catch(() => undefined)
    this.timer = setInterval(check, DAY)
    this.first = setTimeout(check, FIRST_CHECK)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    if (this.first) clearTimeout(this.first)
    this.timer = null
    this.first = null
  }

  /** Asks GitHub for the latest release; a newer one for this Mac becomes the offer. */
  async check(): Promise<void> {
    if (this.busy || !this.checksOn || !this.d.publicKey) return
    const res = await this.get(
      this.d.feed ?? RELEASES_API,
      'application/vnd.github+json',
      AbortSignal.timeout(ASK_TIMEOUT)
    )
    const update = readRelease(await res.json(), this.d.arch, this.d.feed !== undefined)
    if (!update || !isNewer(this.d.version, update.version) || this.busy) return
    this.offer = update
    // A failure he hasn't dismissed stays: it may be telling him to drag the app across by hand.
    if (this.state.step === 'failed' || this.state.step === 'installing') return
    if (this.snoozed(update.version)) return
    this.set({ step: 'available', version: update.version, page: update.page })
  }

  /** He pressed Later on this version less than SNOOZE ago. A newer version is offered at once. */
  private snoozed(version: string): boolean {
    const [what, until] = (this.d.settings.get('update_later') ?? '').split('|')
    return what === version && Date.now() < Number(until)
  }

  dismiss(): void {
    if (this.state.step === 'available')
      this.d.settings.set('update_later', `${this.state.version}|${Date.now() + SNOOZE}`)
    if (this.state.step !== 'downloading' && this.state.step !== 'installing')
      this.set({ step: 'none' })
  }

  /** Download, check, stage and swap; any failure leaves the app as it was and says why. */
  async install(): Promise<void> {
    const update = this.offer
    if (!update || this.busy) return
    this.busy = true
    let folder: string | null = null
    try {
      await mkdir(this.d.dir, { recursive: true })
      // A fresh folder each time, so nothing already at the path (a link, an old file) is used.
      folder = await mkdtemp(join(this.d.dir, 'download-'))
      const dmg = join(folder, update.dmg.name)
      this.set({ step: 'downloading', version: update.version, percent: 0 })
      const sha256 = await this.download(update.dmg, dmg, (percent) =>
        this.set({ step: 'downloading', version: update.version, percent })
      )
      const signature = await readCapped(
        await this.get(update.sig.url, undefined, AbortSignal.timeout(ASK_TIMEOUT)),
        MAX_SIG
      )
      if (update.dmg.sha256 && update.dmg.sha256 !== sha256) throw new UpdateError('network')
      const message = updateMessage(update.version, update.dmg.name, sha256)
      if (!signedByHim(this.d.publicKey, message, signature)) throw new UpdateError('unsigned')

      this.set({ step: 'installing', version: update.version })
      const bundle = this.d.bundle
      if (!bundle || !(await writable(dirname(bundle)))) {
        await this.d.openPath(dmg)
        throw new UpdateError('manual')
      }
      // The file must still be the one that was checked when it is mounted.
      if ((await sha256File(dmg)) !== sha256) throw new UpdateError('unsigned')
      const staged = await this.stage(dmg, bundle, update.version)
      const script = join(this.d.dir, 'swap.sh')
      await writeFile(script, SWAP_SCRIPT, { mode: 0o700 })
      await rm(this.logPath, { force: true })
      this.d.settings.set('update_installing', update.version)
      this.d.spawnDetached('/bin/sh', [
        script,
        String(this.d.pid),
        bundle,
        staged,
        dmg,
        this.logPath,
        '/usr/bin/open'
      ])
      this.d.quit()
      // Still here after the script gave up waiting: say so instead of "installing" for ever.
      setTimeout(() => void this.stillHere(update.version), QUIT_LIMIT).unref()
    } catch (e) {
      const reason = e instanceof UpdateError ? e.reason : diskFull(e) ? 'disk' : 'network'
      // The dmg is kept only when it was opened for a drag by hand; otherwise it would sit there
      // taking room (a full disk most of all), and each Retry would add another.
      if (folder && reason !== 'manual') await rm(folder, { recursive: true, force: true })
      this.set({ step: 'failed', version: update.version, reason })
    } finally {
      this.busy = false
    }
  }

  private async stillHere(version: string): Promise<void> {
    if (this.state.step !== 'installing') return
    await this.readLastSwap()
    if (this.state.step === 'installing') this.set({ step: 'failed', version, reason: 'manual' })
  }

  private get logPath(): string {
    return join(this.d.dir, 'last-swap.txt')
  }

  private set(state: UpdateState): void {
    this.state = state
    this.d.send(state)
  }

  /** A GET that follows redirects only to GitHub (or the test feed's own files). */
  private async get(
    url: string,
    accept = 'application/octet-stream',
    signal?: AbortSignal
  ): Promise<Response> {
    let next = url
    for (let hop = 0; hop < 5; hop++) {
      // A test feed's own file:// addresses are allowed, but a redirect only ever goes to GitHub.
      if (hop === 0 ? !this.mayFetch(next) : !allowedHost(next)) throw new UpdateError('network')
      const res = await this.d.fetch(next, {
        redirect: 'manual',
        ...(signal ? { signal } : {}),
        headers: { 'User-Agent': 'Learning-Curve-updater', Accept: accept }
      })
      const to = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
      if (to) {
        next = new URL(to, next).toString()
        continue
      }
      if (!res.ok) throw new UpdateError('network')
      return res
    }
    throw new UpdateError('network')
  }

  private mayFetch(url: string): boolean {
    return allowedHost(url) || (this.d.feed !== undefined && url.startsWith('file://'))
  }

  /**
   * Streams the file to `dest` (which must not exist yet), never past its size, and returns its
   * SHA-256 (hex). A full disk, a broken connection or a minute without data fails it cleanly.
   */
  private async download(
    file: ReleaseFile,
    dest: string,
    progress: (percent: number) => void
  ): Promise<string> {
    const idle = new AbortController()
    let timer = setTimeout(() => idle.abort(), IDLE)
    const poke = (): void => {
      clearTimeout(timer)
      timer = setTimeout(() => idle.abort(), IDLE)
    }
    const hash = createHash('sha256')
    let got = 0
    let shown = 0
    try {
      const res = await this.get(file.url, undefined, idle.signal)
      if (!res.body) throw new UpdateError('network')
      const meter = new Transform({
        transform(chunk: Buffer, _encoding, done): void {
          got += chunk.length
          if (got > file.size) return done(new UpdateError('network'))
          hash.update(chunk)
          poke()
          const percent = Math.floor((got / file.size) * 100)
          if (percent > shown) progress((shown = percent))
          done(null, chunk)
        }
      })
      await pipeline(
        Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]),
        meter,
        createWriteStream(dest, { flags: 'wx', mode: 0o600 }),
        { signal: idle.signal }
      )
    } catch (e) {
      throw e instanceof UpdateError ? e : new UpdateError(diskFull(e) ? 'disk' : 'network')
    } finally {
      clearTimeout(timer)
    }
    if (got !== file.size) throw new UpdateError('network')
    return hash.digest('hex')
  }

  /**
   * Copies the app out of the dmg next to the running one, and checks it is a Learning Curve of
   * the offered version with an intact signature. Returns the staged copy.
   */
  private async stage(dmg: string, bundle: string, version: string): Promise<string> {
    const mount = await mkdtemp(join(this.d.dir, 'mount-'))
    const staged = join(dirname(bundle), `.Learning Curve ${version}.app`)
    await rm(staged, { recursive: true, force: true })
    try {
      await this.d.run('/usr/bin/hdiutil', [
        'attach',
        '-nobrowse',
        '-readonly',
        '-noautoopen',
        '-mountpoint',
        mount,
        dmg
      ])
      await this.d.run('/usr/bin/ditto', [join(mount, basename(bundle)), staged])
      const plist = join(staged, 'Contents', 'Info.plist')
      const read = async (key: string): Promise<string> =>
        (await this.d.run('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', plist])).trim()
      // The same app as the one running (the Trial only ever updates to a Trial).
      const own = join(bundle, 'Contents', 'Info.plist')
      const ownId = (
        await this.d.run('/usr/bin/plutil', [
          '-extract',
          'CFBundleIdentifier',
          'raw',
          '-o',
          '-',
          own
        ])
      ).trim()
      if (!ownId || (await read('CFBundleIdentifier')) !== ownId) throw new UpdateError('unsigned')
      if ((await read('CFBundleShortVersionString')) !== version) throw new UpdateError('unsigned')
      await this.d.run('/usr/bin/codesign', ['--verify', '--deep', '--strict', staged])
      return staged
    } catch (e) {
      await rm(staged, { recursive: true, force: true })
      if (e instanceof UpdateError) throw e
      // No room for the new copy: a drag by hand would fail the same way.
      if (diskFull(e)) throw new UpdateError('disk')
      await this.d.openPath(dmg)
      throw new UpdateError('manual')
    } finally {
      // Always, even when attach failed: it may have mounted before it timed out.
      await this.d.run('/usr/bin/hdiutil', ['detach', mount, '-force']).catch(() => '')
      await rm(mount, { recursive: true, force: true })
    }
  }

  private async removeDownloads(): Promise<void> {
    const names = await readdir(this.d.dir).catch(() => [] as string[])
    for (const name of names)
      if (name.startsWith('download-') || name.endsWith('.dmg'))
        await rm(join(this.d.dir, name), { recursive: true, force: true })
  }

  /** After a swap: "updated" once, or the fallback when macOS refused the swap. */
  private async readLastSwap(): Promise<void> {
    const version = this.d.settings.get('update_installing')
    if (!version) return
    this.d.settings.set('update_installing', null)
    const result = readSwapLog(await readFile(this.logPath, 'utf8').catch(() => null))
    await rm(this.logPath, { force: true })
    if (result === 'ok' && this.d.version === version) this.set({ step: 'installed', version })
    // Every other outcome opened the dmg for a drag by hand (swap-script.ts).
    else if (result) this.set({ step: 'failed', version, reason: 'manual' })
  }
}

async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

/** A small text body, refused once it grows past `max` bytes. */
async function readCapped(res: Response, max: number): Promise<string> {
  const parts: Uint8Array[] = []
  let size = 0
  if (!res.body) return ''
  for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += part.length
    if (size > max) throw new UpdateError('unsigned')
    parts.push(part)
  }
  return Buffer.concat(parts).toString('utf8')
}

async function writable(dir: string): Promise<boolean> {
  return access(dir, constants.W_OK).then(
    () => true,
    () => false
  )
}
