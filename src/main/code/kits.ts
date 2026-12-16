/**
 * The language kits Learning Curve downloads for itself (code languages design 2026-12-15): the
 * Rust compiler, a Java JDK and the .NET SDK, each only when the Mac has no suitable one of its
 * own. Every file comes from its project's official host over HTTPS, its checksum (published by
 * that project) is checked before anything is unpacked, and it is unpacked into a temporary
 * folder that is renamed into place only when complete, so a broken download never looks
 * installed. Kits live in the app's data folder under `toolchains/`; nothing else on the Mac is
 * touched, and nothing needs a password.
 */
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  cpSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync
} from 'node:fs'
import { join } from 'node:path'
import type { InstallStep } from '../../core/code/kit-status'

/** The kits the app can download. */
export type DownloadKit = 'rust' | 'java' | 'dotnet'
export const DOWNLOAD_KITS: DownloadKit[] = ['rust', 'java', 'dotnet']

export type Arch = 'arm64' | 'x64'

/** One file to download, and the checksum its project publishes for it. */
export interface KitFile {
  url: string
  algorithm: 'sha256' | 'sha512'
  hash: string
  /** Its size in bytes, when the project says. */
  size?: number
}

/** The hosts kits and their metadata come from. Redirects must stay on these too. */
export const OFFICIAL_HOSTS = new Set([
  // Rust's own distribution server.
  'static.rust-lang.org',
  // Adoptium's API, and GitHub, where its Temurin builds are published.
  'api.adoptium.net',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  // Microsoft's .NET builds and release metadata.
  'builds.dotnet.microsoft.com',
  'dotnetcli.azureedge.net',
  'dotnetcli.blob.core.windows.net'
])

/** Where each kit's list of builds is published. */
export function metadataUrl(kit: DownloadKit, arch: Arch): string {
  switch (kit) {
    case 'rust':
      return 'https://static.rust-lang.org/dist/channel-rust-stable.toml'
    case 'java':
      return `https://api.adoptium.net/v3/assets/latest/21/hotspot?architecture=${arch === 'arm64' ? 'aarch64' : 'x64'}&image_type=jdk&os=mac&vendor=eclipse`
    case 'dotnet':
      return 'https://builds.dotnet.microsoft.com/dotnet/release-metadata/10.0/releases.json'
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const HEX = (n: number): RegExp => new RegExp(`^[0-9a-f]{${n}}$`)

/** The Rust target for a Mac. */
export const rustTarget = (arch: Arch): string =>
  arch === 'arm64' ? 'aarch64-apple-darwin' : 'x86_64-apple-darwin'

/**
 * The compiler and standard library for this Mac from Rust's stable channel manifest (TOML):
 * `[pkg.rustc.target.<triple>]` and `[pkg.rust-std.target.<triple>]`, each with `xz_url` and
 * `xz_hash` (sha256). Read line by line: the app needs only these two tables.
 */
export function pickRust(manifest: string, arch: Arch): KitFile[] {
  const target = rustTarget(arch)
  const tables = new Map<string, Record<string, string>>()
  let current: Record<string, string> | null = null
  for (const raw of manifest.split('\n')) {
    const line = raw.trim()
    const head = /^\[([^\]]+)\]$/.exec(line)
    if (head) {
      current = {}
      tables.set(head[1], current)
      continue
    }
    const kv = /^([A-Za-z0-9_-]+)\s*=\s*"([^"]*)"$/.exec(line)
    if (kv && current) current[kv[1]] = kv[2]
  }
  return ['rustc', 'rust-std'].map((pkg) => {
    const t = tables.get(`pkg.${pkg}.target.${target}`)
    if (!t || t.available === 'false' || !t.xz_url || !t.xz_hash)
      throw new Error(`Rust's manifest has no ${pkg} for ${target}.`)
    if (!HEX(64).test(t.xz_hash)) throw new Error(`Rust's manifest gives ${pkg} no sha256.`)
    return { url: t.xz_url, algorithm: 'sha256' as const, hash: t.xz_hash }
  })
}

/** The Temurin JDK 21 for this Mac from Adoptium's API answer: its tarball and sha256. */
export function pickTemurin(assets: unknown, arch: Arch): KitFile {
  const want = arch === 'arm64' ? 'aarch64' : 'x64'
  const list = Array.isArray(assets) ? assets : []
  for (const a of list) {
    const b = isObject(a) && isObject(a.binary) ? a.binary : null
    const p = b && isObject(b.package) ? b.package : null
    if (!b || !p) continue
    if (b.architecture !== want || b.os !== 'mac' || b.image_type !== 'jdk') continue
    if (typeof p.link !== 'string' || !p.link.endsWith('.tar.gz')) continue
    if (typeof p.checksum !== 'string' || !HEX(64).test(p.checksum)) continue
    return {
      url: p.link,
      algorithm: 'sha256',
      hash: p.checksum,
      ...(typeof p.size === 'number' ? { size: p.size } : {})
    }
  }
  throw new Error(`Adoptium lists no JDK 21 for a ${arch} Mac.`)
}

/** The .NET 10 SDK for this Mac from Microsoft's release metadata: its tarball and sha512. */
export function pickDotnet(metadata: unknown, arch: Arch): KitFile {
  const rid = arch === 'arm64' ? 'osx-arm64' : 'osx-x64'
  const releases = isObject(metadata) && Array.isArray(metadata.releases) ? metadata.releases : []
  const latest = isObject(metadata) ? metadata['latest-sdk'] : undefined
  // The newest release first; the one whose SDK is the latest SDK if it says which.
  const ordered = [
    ...releases.filter((r) => isObject(r) && isObject(r.sdk) && r.sdk.version === latest),
    ...releases
  ]
  for (const r of ordered) {
    const sdk = isObject(r) && isObject(r.sdk) ? r.sdk : null
    const files = sdk && Array.isArray(sdk.files) ? sdk.files : []
    for (const f of files) {
      if (!isObject(f) || f.rid !== rid) continue
      if (typeof f.name !== 'string' || !/^dotnet-sdk.*\.tar\.gz$/.test(f.name)) continue
      if (typeof f.url !== 'string' || typeof f.hash !== 'string') continue
      const hash = f.hash.toLowerCase()
      if (!HEX(128).test(hash)) continue
      return { url: f.url, algorithm: 'sha512', hash }
    }
  }
  throw new Error(`Microsoft lists no .NET 10 SDK for a ${arch} Mac.`)
}

/** Refuses anything but HTTPS to an official host. */
export function checkUrl(url: string): URL {
  const u = new URL(url)
  if (u.protocol !== 'https:' || !OFFICIAL_HOSTS.has(u.hostname))
    throw new Error(`Refused to download from ${u.protocol}//${u.hostname}.`)
  return u
}

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>

/** Fetches from an official host, following at most five redirects, each checked the same way. */
export async function officialFetch(fetchFn: Fetch, url: string): Promise<Response> {
  let at = url
  for (let hop = 0; hop < 6; hop++) {
    checkUrl(at)
    const res = await fetchFn(at, { redirect: 'manual' })
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get('location')
      if (!next) throw new Error(`A redirect from ${new URL(at).hostname} named no address.`)
      at = new URL(next, at).toString()
      continue
    }
    if (!res.ok) throw new Error(`${new URL(at).hostname} answered ${res.status}.`)
    return res
  }
  throw new Error('Too many redirects.')
}

/** Raised when a download's checksum isn't the published one. */
export class ChecksumError extends Error {
  constructor(url: string) {
    super(`The download from ${new URL(url).hostname} didn't match its published checksum.`)
    this.name = 'ChecksumError'
  }
}

/**
 * Downloads one file to `dest`, hashing it on the way, and throws ChecksumError when the hash
 * isn't the published one. `onBytes` hears how much has arrived.
 */
export async function downloadVerified(
  fetchFn: Fetch,
  file: KitFile,
  dest: string,
  onBytes?: (got: number, total: number | null) => void
): Promise<void> {
  const res = await officialFetch(fetchFn, file.url)
  const length = Number(res.headers.get('content-length'))
  const total = Number.isFinite(length) && length > 0 ? length : (file.size ?? null)
  const hash = createHash(file.algorithm)
  const out = createWriteStream(dest)
  let got = 0
  try {
    if (!res.body) throw new Error('The download was empty.')
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      hash.update(chunk)
      got += chunk.length
      if (!out.write(chunk)) await new Promise<void>((r) => out.once('drain', () => r()))
      onBytes?.(got, total)
    }
  } finally {
    await new Promise<void>((resolve, reject) => {
      out.on('error', reject)
      out.end(() => resolve())
    })
  }
  if (hash.digest('hex') !== file.hash.toLowerCase()) throw new ChecksumError(file.url)
}

/** Unpacks a .tar.gz or .tar.xz with macOS's own tar, which refuses paths that leave `into`. */
export function untar(archive: string, into: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/tar', ['-xf', archive, '-C', into], {
      stdio: ['ignore', 'ignore', 'pipe'],
      env: { PATH: '/usr/bin:/bin' }
    })
    let err = ''
    child.stderr.on('data', (b: Buffer) => (err += b.toString()))
    child.on('error', reject)
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`Unpacking failed: ${err.trim().slice(0, 300)}`))
    )
  })
}

export interface InstallDeps {
  /** The toolchains folder: kits are installed as its subfolders. */
  root: string
  arch: Arch
  fetch: Fetch
  onStep?: (s: InstallStep) => void
  /** Unpacks an archive (macOS's tar unless a test says otherwise). */
  untar?: (archive: string, into: string) => Promise<void>
}

/** The folder each kit is installed in. */
export const kitDir = (root: string, kit: DownloadKit): string => join(root, kit)

/** The program inside a kit's own folder, which shows the kit is complete. */
const PROGRAM: Record<DownloadKit, string[]> = {
  rust: ['bin', 'rustc'],
  java: ['Contents', 'Home', 'bin', 'java'],
  dotnet: ['dotnet']
}

/** The program of a kit installed in `root`. */
export const kitProgram = (root: string, kit: DownloadKit): string =>
  join(kitDir(root, kit), ...PROGRAM[kit])

/** Temporary install folders start with this; any left over from a crash are removed. */
const PARTIAL = '.partial-'

/** Removes install folders a crash or a quit left half done. */
export function clearPartials(root: string): void {
  if (!existsSync(root)) return
  for (const name of readdirSync(root))
    if (name.startsWith(PARTIAL)) rmSync(join(root, name), { recursive: true, force: true })
}

const onlyDir = (dir: string): string => {
  const names = readdirSync(dir).filter((n) => !n.startsWith('.'))
  if (names.length !== 1 || !statSync(join(dir, names[0])).isDirectory())
    throw new Error('The download held something other than one folder.')
  return join(dir, names[0])
}

/**
 * Downloads, checks and unpacks a kit, then renames it into place. On any failure the temporary
 * folder is removed and nothing is installed. Returns the kit's folder.
 */
export async function installKit(kit: DownloadKit, deps: InstallDeps): Promise<string> {
  const unpack = deps.untar ?? untar
  const target = kitDir(deps.root, kit)
  if (existsSync(kitProgram(deps.root, kit))) return target
  mkdirSync(deps.root, { recursive: true })
  const work = join(deps.root, `${PARTIAL}${kit}-${randomUUID().slice(0, 8)}`)
  mkdirSync(work)
  try {
    const meta = await officialFetch(deps.fetch, metadataUrl(kit, deps.arch))
    const files =
      kit === 'rust'
        ? pickRust(await meta.text(), deps.arch)
        : kit === 'java'
          ? [pickTemurin(await meta.json(), deps.arch)]
          : [pickDotnet(await meta.json(), deps.arch)]
    // Every file is downloaded and checked before any is unpacked.
    const sizes = files.map((f) => f.size ?? 0)
    const archives: string[] = []
    for (const [i, f] of files.entries()) {
      const archive = join(work, `download-${i}${f.url.endsWith('.xz') ? '.tar.xz' : '.tar.gz'}`)
      const before = sizes.slice(0, i).reduce((a, b) => a + b, 0)
      await downloadVerified(deps.fetch, f, archive, (got, total) => {
        if (total) sizes[i] = total
        const all = sizes.every((s) => s > 0) ? sizes.reduce((a, b) => a + b, 0) : null
        deps.onStep?.({ step: 'download', got: before + got, total: all })
      })
      archives.push(archive)
    }
    deps.onStep?.({ step: 'unpack' })
    const ready = join(work, 'ready')
    if (kit === 'rust') {
      // The compiler and its standard library come as two packages: merged into one prefix.
      mkdirSync(ready)
      for (const [i, archive] of archives.entries()) {
        const into = join(work, `unpacked-${i}`)
        mkdirSync(into)
        await unpack(archive, into)
        const top = onlyDir(into)
        for (const component of readdirSync(top)) {
          const dir = join(top, component)
          if (!statSync(dir).isDirectory()) continue
          cpSync(dir, ready, { recursive: true })
        }
      }
    } else {
      const into = join(work, 'unpacked')
      mkdirSync(into)
      await unpack(archives[0], into)
      // The JDK comes as one folder (jdk-21…); the .NET SDK as its files at the top.
      renameSync(kit === 'java' ? onlyDir(into) : into, ready)
    }
    if (!existsSync(join(ready, ...PROGRAM[kit])))
      throw new Error(`The ${kit} download has no ${PROGRAM[kit].join('/')}.`)
    rmSync(target, { recursive: true, force: true })
    renameSync(ready, target)
    return target
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

/** Removes the app's own copy of a kit (never one of the Mac's). */
export function removeKit(root: string, kit: DownloadKit): void {
  rmSync(kitDir(root, kit), { recursive: true, force: true })
  // .NET's caches (its NuGet packages and first-run files) go with it.
  if (kit === 'dotnet') rmSync(join(root, 'dotnet-home'), { recursive: true, force: true })
}
