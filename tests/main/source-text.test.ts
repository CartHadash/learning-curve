import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { SourceText } from '../../src/main/library/source-text'
import { PdfTextError } from '../../src/main/library/pdftext'
import { makeZip } from '../fixtures/make-zip'

const pdf = {
  info: vi.fn(async () => ({ pages: 9, outline: [] })),
  pages: vi.fn(async () => [{ page: 1, text: 'from the PDF helper' }]),
  ocr: vi.fn(async () => [{ page: 1, text: 'ocr' }]),
  render: vi.fn(async () => ({ width: 1, height: 1 }))
}

describe('SourceText', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lc-src-'))
  const py = join(dir, 'shapes.py')
  writeFileSync(py, ['class Box:', '    def size(self):', '        return 1'].join('\n'))

  it('sends PDFs to the PDF helper', async () => {
    const s = new SourceText(pdf)
    expect(await s.info('/lib/book.pdf')).toEqual({ pages: 9, outline: [] })
    expect(await s.pages('/lib/book.pdf', 1, 1)).toEqual([{ page: 1, text: 'from the PDF helper' }])
  })

  it('reads a code file itself: its pages, chapter map and a range of pages', async () => {
    const s = new SourceText(pdf)
    expect(await s.info(py)).toEqual({
      pages: 1,
      outline: [
        { title: 'class Box', page: 1, depth: 0 },
        { title: 'def size', page: 1, depth: 1 }
      ]
    })
    expect(await s.pages(py, 1, 5)).toEqual([
      { page: 1, text: '1 | class Box:\n2 |     def size(self):\n3 |         return 1' }
    ])
    // Recognition reads the same text; there is nothing to draw.
    expect(await s.ocr(py, 1, 1)).toEqual(await s.pages(py, 1, 1))
    await expect(s.render(py, 1, join(dir, 'x.jpg'))).rejects.toThrow()
  })

  it('refuses a text file that is too big, as an unreadable file', async () => {
    const big = join(dir, 'dump.txt')
    writeFileSync(big, 'x'.repeat(3 * 1024 * 1024))
    const err = await new SourceText(pdf).info(big).catch((e) => e)
    expect(err).toBeInstanceOf(PdfTextError)
    expect(err.message).toMatch(/too big/)
  })

  it('a broken notebook is an unreadable file with a plain reason', async () => {
    const nb = join(dir, 'broken.ipynb')
    writeFileSync(nb, '{"cells": [')
    const err = await new SourceText(pdf).info(nb).catch((e) => e)
    expect(err).toBeInstanceOf(PdfTextError)
    expect(err.message).toMatch(/notebook/)
  })
})

describe('SourceText: one read per file', () => {
  it('parses a file once for several page reads while it is unchanged', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lc-src-'))
    const py = join(dir, 'big.py')
    writeFileSync(py, Array.from({ length: 300 }, (_, i) => `x = ${i}`).join('\n'))
    const reads: string[] = []
    const s = new SourceText(pdf, {
      readFile: async (p: string) => {
        reads.push(p)
        return (await import('node:fs/promises')).readFile(p, 'utf8')
      }
    })
    await s.info(py)
    await s.pages(py, 1, 2)
    await s.pages(py, 3, 4)
    expect(reads).toHaveLength(1)
    writeFileSync(py, 'changed = True')
    const later = new Date(Date.now() + 5000)
    ;(await import('node:fs')).utimesSync(py, later, later)
    expect((await s.pages(py, 1, 1))[0].text).toContain('changed')
    expect(reads).toHaveLength(2)
  })
})

describe('SourceText: photos and decks', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lc-src-'))

  it('reads a photo as one page of recognised text, and draws it', async () => {
    const photo = join(dir, 'made-up board.jpg')
    writeFileSync(photo, 'not really a picture')
    const ocrImage = vi.fn(async () => 'Made-up notes on waves')
    const renderImage = vi.fn(async () => ({ width: 2, height: 3 }))
    const s = new SourceText({ ...pdf, ocrImage, renderImage })
    expect(await s.info(photo)).toEqual({ pages: 1, outline: [] })
    expect(await s.pages(photo, 1, 1)).toEqual([{ page: 1, text: 'Made-up notes on waves' }])
    expect(await s.ocr(photo, 1, 1)).toEqual([{ page: 1, text: 'Made-up notes on waves' }])
    // Read once, however often it is asked for.
    expect(ocrImage).toHaveBeenCalledTimes(1)
    expect(await s.render(photo, 1, join(dir, 'out.jpg'))).toEqual({ width: 2, height: 3 })
    expect(pdf.info).not.toHaveBeenCalledWith(photo, undefined)
  })

  it('reads a deck one slide a page, in the order it shows them', async () => {
    const deck = join(dir, 'made-up waves.pptx')
    const slide = (t: string, body: string): string =>
      `<p:sld><p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:txBody></p:sp><p:sp><p:txBody><a:p><a:r><a:t>${body}</a:t></a:r></a:p></p:txBody></p:sp></p:sld>`
    writeFileSync(
      deck,
      makeZip([
        { name: 'ppt/slides/slide1.xml', text: slide('Made-up speed', 'v = f λ') },
        { name: 'ppt/slides/slide2.xml', text: slide('Made-up intro', 'Waves carry energy') },
        { name: 'ppt/media/image1.png', text: 'pixels', store: true },
        {
          name: 'ppt/presentation.xml',
          text: '<p:presentation><p:sldIdLst><p:sldId r:id="rId3"/><p:sldId r:id="rId2"/></p:sldIdLst></p:presentation>'
        },
        {
          name: 'ppt/_rels/presentation.xml.rels',
          text: '<Relationships><Relationship Id="rId2" Target="slides/slide1.xml"/><Relationship Id="rId3" Target="slides/slide2.xml"/></Relationships>'
        }
      ])
    )
    const s = new SourceText(pdf)
    expect(await s.info(deck)).toEqual({
      pages: 2,
      outline: [
        { title: 'Made-up intro', page: 1, depth: 0 },
        { title: 'Made-up speed', page: 2, depth: 0 }
      ]
    })
    expect(await s.pages(deck, 2, 2)).toEqual([{ page: 2, text: 'Made-up speed\nv = f λ' }])
    await expect(s.render(deck, 1, join(dir, 'x.jpg'))).rejects.toThrow()
  })

  it('a damaged deck is an unreadable file with a plain reason', async () => {
    const deck = join(dir, 'broken.pptx')
    writeFileSync(deck, 'not a zip at all')
    const err = await new SourceText(pdf).info(deck).catch((e) => e)
    expect(err).toBeInstanceOf(PdfTextError)
    expect(err.message).toMatch(/deck could not be read/)
  })
})
