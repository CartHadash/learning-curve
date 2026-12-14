/**
 * The app's own addresses for pictures: lc-photo:// for photos of his working (only inside the
 * uploads folder) and lc-page://file-<id>/<page> for pages of his library files, drawn on demand.
 */
import { existsSync, mkdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'path'
import { nativeImage, protocol } from 'electron'
import type { LibraryRepo } from '../db/library-repo'
import type { SourceText } from '../library/source-text'
import { bandRect } from '../../core/pipeline/retype-check'
import { loadUpload } from '../lesson/uploads'

export type DrawPage = (
  fileId: number,
  page: number,
  size: number,
  top?: string | null,
  bottom?: string | null
) => Promise<Buffer | null>

export function registerPictureProtocols(deps: {
  uploadsDir: string
  pageCache: string
  library: LibraryRepo
  sourceText: SourceText
}): { drawPage: DrawPage } {
  const { uploadsDir, pageCache, library: libraryRepo, sourceText } = deps
  protocol.handle('lc-photo', async (req) => {
    const url = new URL(req.url)
    try {
      const path = join(
        uploadsDir,
        ...url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
      )
      const image = loadUpload(uploadsDir, path) // refuses anything outside the uploads folder
      return new Response(Buffer.from(image.base64, 'base64'), {
        headers: { 'content-type': image.mediaType }
      })
    } catch {
      return new Response('', { status: 404 })
    }
  })
  /**
   * One page of a library file as a JPEG, or its band between top and bottom (0 to 1 from the
   * page top) when both are given. Null when the file or page is unknown or cannot be drawn.
   */
  const drawPage: DrawPage = async (fileId, page, size, top = null, bottom = null) => {
    const file = libraryRepo.getFile(fileId)
    if (!file || !Number.isInteger(page) || page < 1) return null
    // Keyed by the file's modified time, so an edited PDF is drawn again.
    const out = join(pageCache, `${file.id}-${page}-${size}-${Math.round(file.mtimeMs)}.jpg`)
    try {
      if (!existsSync(out)) {
        mkdirSync(pageCache, { recursive: true })
        await sourceText.render(file.path, page, out, size)
      }
      const jpeg = await readFile(out)
      // A band cuts out one question's part of the page (a real question on a paper).
      const whole = nativeImage.createFromBuffer(jpeg)
      const { width, height } = whole.getSize()
      const band = bandRect(width, height, top, bottom)
      return band ? whole.crop(band).toJPEG(85) : jpeg
    } catch {
      return null
    }
  }
  protocol.handle('lc-page', async (req) => {
    const url = new URL(req.url)
    // The host is file-<id>: a bare number would be read as an IP address (1 → 0.0.0.1).
    const fileId = Number(/^file-(\d+)$/.exec(url.hostname)?.[1])
    const size = url.searchParams.get('size') === 'large' ? 1600 : 600
    const body = await drawPage(
      fileId,
      Number(url.pathname.slice(1)),
      size,
      url.searchParams.get('top'),
      url.searchParams.get('bottom')
    )
    return body
      ? new Response(new Uint8Array(body), { headers: { 'content-type': 'image/jpeg' } })
      : new Response('', { status: 404 })
  })
  return { drawPage }
}
