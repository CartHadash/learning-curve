import { generateKeyPairSync, sign } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  allowedHost,
  isNewer,
  readRelease,
  signedByHim,
  updateMessage
} from '../../src/core/update/release'

const HEX = 'a'.repeat(64)
const asset = (name: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  name,
  size: 100,
  digest: `sha256:${HEX}`,
  browser_download_url: `https://github.com/CartHadash/learning-curve/releases/download/v0.2.2/${name}`,
  ...extra
})
const release = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  tag_name: 'v0.2.2',
  html_url: 'https://github.com/CartHadash/learning-curve/releases/tag/v0.2.2',
  draft: false,
  prerelease: false,
  assets: [asset('Learning-Curve-0.2.2-arm64.dmg'), asset('Learning-Curve-0.2.2-arm64.dmg.sig')],
  ...extra
})

describe('isNewer', () => {
  it('compares versions number by number', () => {
    expect(isNewer('0.2.1', 'v0.2.2')).toBe(true)
    expect(isNewer('0.2.9', '0.10.0')).toBe(true)
    expect(isNewer('0.2.1', '0.2.1')).toBe(false)
    expect(isNewer('0.3.0', '0.2.9')).toBe(false)
  })

  it('never offers a tag it cannot read', () => {
    expect(isNewer('0.2.1', 'v0.3.0-beta')).toBe(false)
    expect(isNewer('0.2.1', 'latest')).toBe(false)
  })
})

describe('allowedHost', () => {
  it('lets through only HTTPS on GitHub hosts', () => {
    expect(allowedHost('https://github.com/a/b')).toBe(true)
    expect(allowedHost('https://release-assets.githubusercontent.com/x')).toBe(true)
    expect(allowedHost('http://github.com/a')).toBe(false)
    expect(allowedHost('https://github.com.evil.example/a')).toBe(false)
    expect(allowedHost('https://user@github.com/a')).toBe(false)
    expect(allowedHost('not a url')).toBe(false)
  })
})

describe('readRelease', () => {
  it('finds the dmg for this chip and its signature', () => {
    const u = readRelease(release(), 'arm64')
    expect(u?.version).toBe('0.2.2')
    expect(u?.dmg).toMatchObject({ name: 'Learning-Curve-0.2.2-arm64.dmg', size: 100, sha256: HEX })
    expect(u?.sig.name).toBe('Learning-Curve-0.2.2-arm64.dmg.sig')
  })

  it('offers nothing without a signature, for another chip, or for a draft or pre-release', () => {
    expect(
      readRelease(release({ assets: [asset('Learning-Curve-0.2.2-arm64.dmg')] }), 'arm64')
    ).toBeNull()
    expect(readRelease(release(), 'x64')).toBeNull()
    expect(readRelease(release({ draft: true }), 'arm64')).toBeNull()
    expect(readRelease(release({ prerelease: true }), 'arm64')).toBeNull()
  })

  it('ignores files hosted anywhere but GitHub', () => {
    const away = asset('Learning-Curve-0.2.2-arm64.dmg', {
      browser_download_url: 'https://example.com/Learning-Curve-0.2.2-arm64.dmg'
    })
    expect(
      readRelease(release({ assets: [away, asset('Learning-Curve-0.2.2-arm64.dmg.sig')] }), 'arm64')
    ).toBeNull()
  })
})

describe('signedByHim', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const raw = Buffer.from(publicKey.export({ format: 'jwk' }).x as string, 'base64url').toString(
    'base64'
  )
  const message = updateMessage('0.2.2', 'Learning-Curve-0.2.2-arm64.dmg', HEX)
  const signature = sign(null, Buffer.from(message), privateKey).toString('base64')

  it('accepts his signature of exactly this release', () => {
    expect(signedByHim(raw, message, signature)).toBe(true)
  })

  it('refuses another file, another key or a broken signature', () => {
    const other = updateMessage('0.2.2', 'Learning-Curve-0.2.2-arm64.dmg', 'b'.repeat(64))
    expect(signedByHim(raw, other, signature)).toBe(false)
    const stranger = generateKeyPairSync('ed25519').publicKey.export({ format: 'jwk' }).x as string
    expect(
      signedByHim(Buffer.from(stranger, 'base64url').toString('base64'), message, signature)
    ).toBe(false)
    expect(signedByHim(raw, message, 'not base64!')).toBe(false)
    expect(signedByHim('', message, signature)).toBe(false)
  })
})
