import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { SourceText } from '../../src/main/library/source-text'
import { PdfTextError } from '../../src/main/library/pdftext'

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
