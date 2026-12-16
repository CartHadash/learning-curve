import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  ChecksumError,
  checkUrl,
  installKit,
  kitProgram,
  metadataUrl,
  officialFetch,
  pickDotnet,
  pickRust,
  pickTemurin,
  removeKit,
  type Fetch
} from '../../src/main/code/kits'

const SHA256 = 'a'.repeat(64)
const SHA512 = 'b'.repeat(128)

describe("picking this Mac's build of each kit", () => {
  it('Temurin: the JDK tarball for Apple silicon or Intel', () => {
    const asset = (architecture: string, link: string): unknown => ({
      binary: {
        architecture,
        os: 'mac',
        image_type: 'jdk',
        package: { link, checksum: SHA256, size: 200 }
      }
    })
    const assets = [
      asset('x64', 'https://github.com/x/jdk-x64.tar.gz'),
      asset('aarch64', 'https://github.com/x/jdk-aarch64.tar.gz'),
      { binary: { architecture: 'aarch64', os: 'mac', image_type: 'jre', package: {} } }
    ]
    expect(pickTemurin(assets, 'arm64')).toEqual({
      url: 'https://github.com/x/jdk-aarch64.tar.gz',
      algorithm: 'sha256',
      hash: SHA256,
      size: 200
    })
    expect(pickTemurin(assets, 'x64').url).toBe('https://github.com/x/jdk-x64.tar.gz')
    expect(() => pickTemurin([], 'arm64')).toThrow(/no JDK 21/)
    expect(metadataUrl('java', 'arm64')).toContain('architecture=aarch64')
    expect(metadataUrl('java', 'x64')).toContain('architecture=x64')
  })

  it('.NET: the SDK tarball of the latest SDK, never the installer package', () => {
    const file = (rid: string, name: string): unknown => ({
      rid,
      name,
      url: `https://builds.dotnet.microsoft.com/${rid}/${name}`,
      hash: SHA512.toUpperCase()
    })
    const meta = {
      'latest-sdk': '10.0.101',
      releases: [
        {
          sdk: {
            version: '10.0.102-preview',
            files: [file('osx-arm64', 'dotnet-sdk-osx-arm64.tar.gz')]
          }
        },
        {
          sdk: {
            version: '10.0.101',
            files: [
              file('osx-arm64', 'dotnet-sdk-osx-arm64.pkg'),
              file('osx-arm64', 'dotnet-sdk-osx-arm64.tar.gz'),
              file('osx-x64', 'dotnet-sdk-osx-x64.tar.gz'),
              file('linux-x64', 'dotnet-sdk-linux-x64.tar.gz')
            ]
          }
        }
      ]
    }
    expect(pickDotnet(meta, 'arm64')).toEqual({
      url: 'https://builds.dotnet.microsoft.com/osx-arm64/dotnet-sdk-osx-arm64.tar.gz',
      algorithm: 'sha512',
      hash: SHA512
    })
    expect(pickDotnet(meta, 'x64').url).toContain('osx-x64')
    expect(() => pickDotnet({ releases: [] }, 'arm64')).toThrow(/no .NET 10 SDK/)
  })

  it("Rust: the compiler and standard library for the Mac's target from the channel manifest", () => {
    const table = (pkg: string, target: string): string =>
      `[pkg.${pkg}.target.${target}]\navailable = true\nxz_url = "https://static.rust-lang.org/dist/${pkg}-${target}.tar.xz"\nxz_hash = "${SHA256}"\n`
    const manifest = [
      'manifest-version = "2"',
      table('rustc', 'aarch64-apple-darwin'),
      table('rustc', 'x86_64-apple-darwin'),
      table('rust-std', 'aarch64-apple-darwin'),
      table('rust-std', 'x86_64-apple-darwin'),
      table('cargo', 'aarch64-apple-darwin')
    ].join('\n')
    expect(pickRust(manifest, 'arm64').map((f) => f.url)).toEqual([
      'https://static.rust-lang.org/dist/rustc-aarch64-apple-darwin.tar.xz',
      'https://static.rust-lang.org/dist/rust-std-aarch64-apple-darwin.tar.xz'
    ])
    expect(pickRust(manifest, 'x64')[0].url).toContain('x86_64-apple-darwin')
    expect(() => pickRust('', 'arm64')).toThrow(/no rustc/)
  })
})

describe('downloads stay on official hosts over HTTPS', () => {
  it('refuses other hosts and plain HTTP', () => {
    expect(() => checkUrl('https://evil.example/jdk.tar.gz')).toThrow(/Refused/)
    expect(() => checkUrl('http://static.rust-lang.org/dist/x')).toThrow(/Refused/)
    expect(checkUrl('https://static.rust-lang.org/dist/x').hostname).toBe('static.rust-lang.org')
  })

  it('checks every redirect too', async () => {
    const fetchFn: Fetch = async () =>
      new Response(null, { status: 302, headers: { location: 'https://evil.example/x' } })
    await expect(officialFetch(fetchFn, 'https://github.com/a')).rejects.toThrow(/Refused/)
  })
})

describe('installing a kit', () => {
  let root: string
  let src: string
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'lc-kits-'))
    src = mkdtempSync(join(tmpdir(), 'lc-kit-src-'))
  })
  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
    rmSync(src, { recursive: true, force: true })
  })

  /** A tarball shaped like Temurin's: one jdk-… folder with Contents/Home/bin/java. */
  function fakeJdk(): Buffer {
    const bin = join(src, 'jdk-21.0.9+10', 'Contents', 'Home', 'bin')
    mkdirSync(bin, { recursive: true })
    writeFileSync(join(bin, 'java'), '#!/bin/sh\necho java\n')
    chmodSync(join(bin, 'java'), 0o755)
    const archive = join(src, 'jdk.tar.gz')
    execFileSync('/usr/bin/tar', ['-czf', archive, '-C', src, 'jdk-21.0.9+10'])
    return readFileSync(archive)
  }

  /** Adoptium's API answer and the tarball, served as if from their hosts. */
  function serve(tarball: Buffer, checksum: string): Fetch {
    return async (url) => {
      if (url.startsWith('https://api.adoptium.net/'))
        return Response.json([
          {
            binary: {
              architecture: 'aarch64',
              os: 'mac',
              image_type: 'jdk',
              package: { link: 'https://github.com/adoptium/jdk.tar.gz', checksum }
            }
          }
        ])
      if (url === 'https://github.com/adoptium/jdk.tar.gz')
        return new Response(null, {
          status: 302,
          headers: { location: 'https://objects.githubusercontent.com/jdk.tar.gz' }
        })
      if (url === 'https://objects.githubusercontent.com/jdk.tar.gz')
        return new Response(new Uint8Array(tarball), {
          headers: { 'content-length': String(tarball.length) }
        })
      return new Response('not found', { status: 404 })
    }
  }

  it('downloads, checks and unpacks it into place, reporting progress', async () => {
    const tarball = fakeJdk()
    const sha = createHash('sha256').update(tarball).digest('hex')
    const steps: string[] = []
    const dir = await installKit('java', {
      root,
      arch: 'arm64',
      fetch: serve(tarball, sha),
      onStep: (s) => steps.push(s.step)
    })
    expect(dir).toBe(join(root, 'java'))
    expect(existsSync(kitProgram(root, 'java'))).toBe(true)
    expect(steps).toContain('download')
    expect(steps.at(-1)).toBe('unpack')
    // Nothing temporary is left beside it.
    expect(readdirSync(root)).toEqual(['java'])
    removeKit(root, 'java')
    expect(readdirSync(root)).toEqual([])
  })

  it('a checksum failure leaves nothing installed, and nothing unpacked', async () => {
    const tarball = fakeJdk()
    let unpacked = false
    await expect(
      installKit('java', {
        root,
        arch: 'arm64',
        fetch: serve(tarball, SHA256),
        untar: async () => {
          unpacked = true
        }
      })
    ).rejects.toBeInstanceOf(ChecksumError)
    expect(unpacked).toBe(false)
    expect(existsSync(kitProgram(root, 'java'))).toBe(false)
    expect(readdirSync(root)).toEqual([])
  })

  it('a download without the program it should hold is not installed', async () => {
    const bin = join(src, 'jdk-21', 'bin')
    mkdirSync(bin, { recursive: true })
    writeFileSync(join(bin, 'readme'), 'no java here')
    const archive = join(src, 'odd.tar.gz')
    execFileSync('/usr/bin/tar', ['-czf', archive, '-C', src, 'jdk-21'])
    const tarball = readFileSync(archive)
    const sha = createHash('sha256').update(tarball).digest('hex')
    await expect(
      installKit('java', { root, arch: 'arm64', fetch: serve(tarball, sha) })
    ).rejects.toThrow(/has no Contents\/Home\/bin\/java/)
    expect(readdirSync(root)).toEqual([])
  })
})
