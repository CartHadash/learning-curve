/**
 * Pure rules for in-app updates (docs/plans/2026-12-17-updater.md): which release is newer, which
 * files of it this Mac needs, where they may be fetched from, and whether he signed them.
 */
import { createHash, createPublicKey, verify } from 'node:crypto'

/** The public repo whose releases the app updates from. */
export const RELEASES_API = 'https://api.github.com/repos/CartHadash/learning-curve/releases/latest'

/** A release file the app may fetch: its name, address, size and GitHub's SHA-256 (hex), if any. */
export interface ReleaseFile {
  name: string
  url: string
  size: number
  sha256: string | null
}
export interface Update {
  version: string
  /** The release's page on GitHub, for What's new. */
  page: string
  dmg: ReleaseFile
  sig: ReleaseFile
}

/** "v0.2.1" or "0.2.1" as numbers; null for anything else (a pre-release tag included). */
export function parseVersion(text: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(text.trim())
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

export function isNewer(current: string, latest: string): boolean {
  const a = parseVersion(current)
  const b = parseVersion(latest)
  if (!a || !b) return false
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return b[i] > a[i]
  return false
}

/** Only HTTPS on GitHub's own hosts: the API, release pages and the asset downloads they redirect to. */
export function allowedHost(url: string): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return false
  const host = u.hostname
  return (
    host === 'github.com' ||
    host === 'api.github.com' ||
    host === 'objects.githubusercontent.com' ||
    host === 'release-assets.githubusercontent.com'
  )
}

const text = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)

function readFile(asset: unknown, testFeed: boolean): ReleaseFile | null {
  if (typeof asset !== 'object' || asset === null) return null
  const a = asset as Record<string, unknown>
  const name = text(a.name)
  const url = text(a.browser_download_url)
  const size = typeof a.size === 'number' && a.size > 0 ? a.size : null
  const reachable = allowedHost(url ?? '') || (testFeed && !!url?.startsWith('file://'))
  if (!name || !url || size === null || !reachable) return null
  const digest = text(a.digest)
  const sha256 = digest && /^sha256:[0-9a-f]{64}$/.test(digest) ? digest.slice(7) : null
  return { name, url, size, sha256 }
}

/**
 * The update a GitHub "latest release" answer offers this Mac (`arch` as Node names it), or null
 * when it isn't one: a draft or pre-release, an odd tag, or no signed dmg for this chip. A test feed
 * (LC_UPDATE_FEED) may also list file:// files; the signature check still applies to them.
 */
export function readRelease(json: unknown, arch: string, testFeed = false): Update | null {
  if (typeof json !== 'object' || json === null) return null
  const r = json as Record<string, unknown>
  if (r.draft === true || r.prerelease === true) return null
  const tag = text(r.tag_name)
  const page = text(r.html_url)
  const version = tag && parseVersion(tag) ? tag.replace(/^v/, '') : null
  if (!version || !page || !Array.isArray(r.assets)) return null
  if (!allowedHost(page) && !testFeed) return null
  const files = r.assets
    .map((a) => readFile(a, testFeed))
    .filter((f): f is ReleaseFile => f !== null)
  const dmg = files.find((f) => f.name === `Learning-Curve-${version}-${arch}.dmg`)
  const sig = dmg && files.find((f) => f.name === `${dmg.name}.sig`)
  return dmg && sig ? { version, page, dmg, sig } : null
}

/** What he signs for each release: the version, the file and its SHA-256, nothing else. */
export function updateMessage(version: string, file: string, sha256: string): string {
  return `learning-curve-update\n${version}\n${file}\n${sha256}\n`
}

export const sha256Hex = (data: Buffer): string => createHash('sha256').update(data).digest('hex')

/**
 * Whether `signature` (base64) is his Ed25519 signature of this release file. `publicKey` is the
 * raw 32-byte key in base64, as public-key.ts holds it. Any malformed input counts as unsigned.
 */
export function signedByHim(publicKey: string, message: string, signature: string): boolean {
  try {
    const raw = Buffer.from(publicKey, 'base64')
    const sig = Buffer.from(signature.trim(), 'base64')
    if (raw.length !== 32 || sig.length !== 64) return false
    const key = createPublicKey({
      key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') },
      format: 'jwk'
    })
    return verify(null, Buffer.from(message), key, sig)
  } catch {
    return false
  }
}
