import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PdfText, PdfTextError } from '../../src/main/library/pdftext'
import { makeImagePdf, makePdf } from '../fixtures/make-pdf'

const BIN = join(__dirname, '../../resources/bin/lc-pdftext')
const canRun = process.platform === 'darwin' && existsSync(BIN)

// Each test runs the real helper program, which takes longer than the usual 5 s when the Mac is
// busy (the whole suite at once, or the system indexing photos).
describe.skipIf(!canRun)('PdfText (the PDFKit helper)', { timeout: 30_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'lc-pdftext-'))
  const book = join(dir, 'sample.pdf')
  writeFileSync(book, makePdf(['Alpha: the dot product', 'Beta: vectors (in 3D)', 'Gamma: planes']))
  const pdf = new PdfText(BIN)

  it('reports the page count', async () => {
    expect((await pdf.info(book)).pages).toBe(3)
  })

  it('reads a range of pages, clamped to the book', async () => {
    const pages = await pdf.pages(book, 2, 9)
    expect(pages.map((p) => p.page)).toEqual([2, 3])
    expect(pages[0].text).toContain('vectors (in 3D)')
  })

  it('gives where each line of a page sits, top to bottom', async () => {
    const lines = await pdf.lines(book, 2)
    expect(lines.length).toBeGreaterThan(0)
    expect(lines.map((l) => l.text).join(' ')).toContain('vectors (in 3D)')
    for (const l of lines) {
      expect(l.top).toBeGreaterThanOrEqual(0)
      expect(l.bottom).toBeLessThanOrEqual(1)
      expect(l.top).toBeLessThan(l.bottom)
    }
  })

  it('names the problem when a file is not a PDF', async () => {
    const bad = join(dir, 'bad.pdf')
    writeFileSync(bad, 'this is not a pdf')
    await expect(pdf.info(bad)).rejects.toMatchObject({ code: 'unreadable' })
    await expect(pdf.info(bad)).rejects.toBeInstanceOf(PdfTextError)
  })

  it('renders a page to a JPEG picture', async () => {
    const out = join(dir, 'page2.jpg')
    const size = await pdf.render(book, 2, out, 800)
    expect(Math.max(size.width, size.height)).toBe(800)
    expect(readFileSync(out).subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8])) // JPEG magic
  })

  it('reads a scanned page (no text layer) with on-device text recognition', async () => {
    // A real text page, photographed: render it to a JPEG, then wrap the picture in a new PDF.
    const source = join(dir, 'source.pdf')
    writeFileSync(source, makePdf(['Photosynthesis makes glucose']))
    const jpg = join(dir, 'scan.jpg')
    const size = await pdf.render(source, 1, jpg, 1400)
    const scan = join(dir, 'scan.pdf')
    writeFileSync(scan, makeImagePdf(readFileSync(jpg), size.width, size.height))

    expect((await pdf.pages(scan, 1, 1))[0].text.trim()).toBe('')
    const [page] = await pdf.ocr(scan, 1, 1)
    expect(page.page).toBe(1)
    expect(page.text.toLowerCase()).toContain('photosynthesis makes glucose')
  }, 30_000)
})
