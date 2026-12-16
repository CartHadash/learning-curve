import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  loadUpload,
  PHOTO_BUDGET,
  saveUpload,
  setUploadsFrozen,
  type UploadDeps
} from '../../src/main/lesson/uploads'

let dir: string
let calls: string[][]

/** A fake `sips`: reports a size, and "converts" or "resizes" by writing the output file. */
function deps(px = 1200): UploadDeps {
  return {
    dir,
    now: () => new Date('2026-11-18T10:00:00Z'),
    id: () => 'photo1',
    run: async (cmd, args) => {
      calls.push([cmd, ...args])
      if (args.includes('-g'))
        return `  pixelWidth: ${px}\n  pixelHeight: ${Math.round(px * 0.75)}\n`
      const out = args[args.indexOf('--out') + 1]
      if (args.includes('--out')) writeFileSync(out, 'converted')
      return ''
    }
  }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'lc-uploads-'))
  calls = []
})

describe('saveUpload', () => {
  it('keeps a small photo as it is, under uploads/<year-month>/', async () => {
    const { path } = await saveUpload('IMG_1.JPG', new Uint8Array(1000), deps())
    expect(path).toBe(join(dir, '2026-11', 'photo1.jpg'))
    expect(existsSync(path)).toBe(true)
    expect(calls.some((c) => c.includes('-Z'))).toBe(false)
  })

  it('turns an iPhone HEIC photo into a JPEG', async () => {
    const { path } = await saveUpload('IMG_2.heic', new Uint8Array(1000), deps())
    expect(path).toBe(join(dir, '2026-11', 'photo1.jpg'))
    expect(calls[0]).toEqual([
      '/usr/bin/sips',
      '-s',
      'format',
      'jpeg',
      join(dir, '2026-11', 'photo1.heic'),
      '--out',
      path
    ])
    expect(existsSync(join(dir, '2026-11', 'photo1.heic'))).toBe(false)
    expect(readFileSync(path, 'utf8')).toBe('converted')
  })

  it('shrinks a large photo (Claude scales big images down anyway, so the extra pixels only cost)', async () => {
    await saveUpload('big.png', new Uint8Array(5 * 1024 * 1024), deps(4000))
    expect(calls.some((c) => c.includes('-Z') && c.includes('2000'))).toBe(true)
    calls = []
    await saveUpload('wide.png', new Uint8Array(1000), deps(6000))
    expect(calls.some((c) => c.includes('-Z'))).toBe(true)
  })

  it('saves a photo still too heavy after shrinking as a JPEG, so ten fit in one message', async () => {
    const { path } = await saveUpload('scan.png', new Uint8Array(2 * 1024 * 1024), deps(1800))
    expect(path).toBe(join(dir, '2026-11', 'photo1.jpg'))
    expect(readFileSync(path, 'utf8')).toBe('converted')
    expect(existsSync(join(dir, '2026-11', 'photo1.png'))).toBe(false)
    expect(calls.at(-1)).toEqual(expect.arrayContaining(['format', 'jpeg', 'formatOptions', '80']))
    expect(PHOTO_BUDGET * 10 * (4 / 3)).toBeLessThan(32 * 1024 * 1024)
  })

  it('refuses other kinds of file, and anything over 25 MB, in plain words', async () => {
    await expect(saveUpload('notes.pdf', new Uint8Array(10), deps())).rejects.toThrow(
      /JPEG, PNG, WebP or HEIC/
    )
    await expect(saveUpload('huge.jpg', new Uint8Array(30 * 1024 * 1024), deps())).rejects.toThrow(
      /25 MB/
    )
  })
})

describe('loadUpload', () => {
  it('reads a saved photo for Claude, and nothing outside the uploads folder', async () => {
    const { path } = await saveUpload('a.png', new Uint8Array([1, 2, 3]), deps())
    expect(loadUpload(dir, path)).toEqual({ mediaType: 'image/png', base64: 'AQID' })
    expect(() => loadUpload(dir, '/etc/hosts')).toThrow(/not a saved photo/i)
    expect(() => loadUpload(dir, join(dir, '..', 'secret.png'))).toThrow(/not a saved photo/i)
  })
})

describe('Start fresh', () => {
  afterEach(() => setUploadsFrozen(false))

  it('writes after Start fresh never recreate the uploads folder', async () => {
    const gone = join(dir, 'uploads') // moved to the Bin
    setUploadsFrozen(true)
    await expect(
      saveUpload('late.jpg', new Uint8Array([1]), { ...deps(), dir: gone })
    ).rejects.toThrow(/starting fresh/i)
    expect(existsSync(gone)).toBe(false)
  })
})
