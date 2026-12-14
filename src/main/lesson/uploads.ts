/**
 * Photos of his working, saved under uploads/<year-month>/ in the app's data folder (never in the
 * repo). macOS's own `sips` turns iPhone HEIC photos into JPEG and shrinks big ones: Claude scales
 * any image down to about 1,600 px before reading it, so a 12-megapixel photo only costs upload time.
 */
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, relative, resolve, isAbsolute } from 'node:path'
import type { TurnImage } from '../engine/model-backend'
import { tMain } from '../language/i18n'

export interface UploadDeps {
  /** The uploads folder. */
  dir: string
  /** Runs a command and returns its output (tests pass a fake). */
  run?: (cmd: string, args: string[]) => Promise<string>
  now?: () => Date
  id?: () => string
}

/** Set by Start fresh: once the data is going to the Bin, nothing may write a new upload (a late
 * photo would otherwise recreate an empty uploads folder in the fresh start). */
let frozen = false
export function setUploadsFrozen(on: boolean): void {
  frozen = on
}

const SIPS = '/usr/bin/sips'
const MAX_BYTES = 25 * 1024 * 1024
/** Above either of these a photo is shrunk to 2,000 px on its longer side. */
const SHRINK_BYTES = 3.75 * 1024 * 1024
const SHRINK_PX = 2000

const MEDIA: Record<string, TurnImage['mediaType']> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp'
}

const runFile = (cmd: string, args: string[]): Promise<string> =>
  new Promise((ok, fail) =>
    execFile(cmd, args, { timeout: 30_000, encoding: 'utf8' }, (err, out) =>
      err ? fail(err) : ok(out)
    )
  )

export async function saveUpload(
  name: string,
  bytes: Uint8Array,
  deps: UploadDeps
): Promise<{ path: string }> {
  if (frozen) throw new Error(tMain('main.app.uploads.starting_fresh'))
  const run = deps.run ?? runFile
  const ext = extname(name).toLowerCase()
  const heic = ext === '.heic' || ext === '.heif'
  if (!heic && !MEDIA[ext]) throw new Error(tMain('main.app.uploads.wrong_type'))
  if (bytes.byteLength > MAX_BYTES) throw new Error(tMain('main.app.uploads.too_big'))

  const month = (deps.now?.() ?? new Date()).toISOString().slice(0, 7)
  const folder = join(deps.dir, month)
  mkdirSync(folder, { recursive: true })
  const id = deps.id?.() ?? randomUUID()
  let path = join(folder, `${id}${heic ? ext : ext === '.jpeg' ? '.jpg' : ext}`)
  writeFileSync(path, bytes)

  try {
    if (heic) {
      const jpg = join(folder, `${id}.jpg`)
      await run(SIPS, ['-s', 'format', 'jpeg', path, '--out', jpg])
      rmSync(path, { force: true })
      path = jpg
    }
    const size = /pixelWidth: (\d+)[\s\S]*pixelHeight: (\d+)/.exec(
      await run(SIPS, ['-g', 'pixelWidth', '-g', 'pixelHeight', path])
    )
    const longest = size ? Math.max(Number(size[1]), Number(size[2])) : 0
    if (statSync(path).size > SHRINK_BYTES || longest > SHRINK_PX)
      await run(SIPS, ['-Z', String(SHRINK_PX), path])
  } catch (e) {
    rmSync(path, { force: true })
    throw new Error(
      tMain('main.app.uploads.unreadable', {
        reason: e instanceof Error ? e.message : String(e)
      }),
      { cause: e }
    )
  }
  return { path }
}

/** A saved photo, as Claude receives it. Only files inside the uploads folder can be read. */
export function loadUpload(dir: string, path: string): TurnImage {
  const rel = relative(resolve(dir), resolve(path))
  const mediaType = MEDIA[extname(path).toLowerCase()]
  if (!rel || rel.startsWith('..') || isAbsolute(rel) || !mediaType)
    throw new Error(tMain('main.app.uploads.not_saved'))
  return { mediaType, base64: readFileSync(path).toString('base64') }
}
