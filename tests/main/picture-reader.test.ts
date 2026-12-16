import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { LibraryRepo } from '../../src/main/db/library-repo'
import { PictureReader, type PictureReaderDeps } from '../../src/main/pipeline/picture-reader'
import { PdfText } from '../../src/main/library/pdftext'
import type { ModelBackend, TurnRequest } from '../../src/main/engine/model-backend'
import type { PageText } from '../../src/core/library/pages'
import { makePdf, makeSlidesPdf } from '../fixtures/make-pdf'

// Everything here is made up: no real slides, and the vision model is always a stand-in.
const TITLE_20 = '2) Fictitious Integrals'
const FORMULA_READ = `${TITLE_20}\n(F(x)de = f(x) +C`
const PROSE =
  'A made-up paragraph of plain prose about rivers and the sea. It runs over several lines\n' +
  'and says nothing about formulas, only words in full sentences, as a page of notes would.'

let db: Db
let library: LibraryRepo
let requests: TurnRequest[]
let reply: (req: TurnRequest) => string
const tmp = mkdtempSync(join(tmpdir(), 'lc-pictures-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

const backend: ModelBackend = {
  async runTurn(req) {
    requests.push(req)
    req.onText(reply(req))
    return { sessionId: 'made-up' }
  }
}

/** A stand-in for the PDF helper: embedded and recognised text per page. */
function fakePdf(embedded: string[], recognised: string[]): PictureReaderDeps['pdf'] {
  const slice = (all: string[], from: number, to: number): PageText[] =>
    all.slice(from - 1, to).map((text, i) => ({ page: from + i, text }))
  return {
    pages: async (_f, from, to) => slice(embedded, from, to),
    ocr: async (_f, from, to) => slice(recognised, from, to),
    render: async (_f, _p, out) => {
      writeFileSync(out, Buffer.from([0xff, 0xd8, 0xff]))
      return { width: 4, height: 3 }
    }
  }
}

function fileWith(pages: string[], path = '/made/Deck.pdf'): number {
  const id = library.upsertFile('', { path, size: 1, mtimeMs: 1 })
  library.addPages(
    id,
    pages.map((text, i) => ({ page: i + 1, text }))
  )
  library.setFileIndexed(id, pages.length)
  return id
}

function reader(pdf: PictureReaderDeps['pdf'], visionOn = true): PictureReader {
  return new PictureReader({ library, pdf, backend, visionOn: () => visionOn, tempDir: tmp })
}

const text = (fileId: number, page: number): string =>
  library.readPages(fileId, [page])[0]?.text ?? ''

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
  library = new LibraryRepo(db)
  requests = []
  reply = () => `# ${TITLE_20}\n\n$\\int f'(x)\\,dx = f(x) + C$`
})

describe('PictureReader', () => {
  it('leaves a text file alone', async () => {
    const pages = [PROSE, PROSE, PROSE]
    const id = fileWith(pages)
    expect(await reader(fakePdf(pages, pages)).read(id, () => undefined)).toBe(true)
    expect(library.pageReads(id).size).toBe(0)
    expect(requests).toHaveLength(0)
  })

  it('reads a picture deck: recognition on every page, the model only for the formula', async () => {
    const embedded = [TITLE_20, 'Made-up photo', '']
    const recognised = [FORMULA_READ, 'Made-up photo\nof a calm made-up beach at sunset', '']
    const id = fileWith(embedded)
    const seen: Array<[number, number]> = []
    await reader(fakePdf(embedded, recognised)).read(id, ({ done, total }) =>
      seen.push([done, total])
    )
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({
      model: 'haiku',
      toolless: true,
      job: { kind: 'file-read' }
    })
    expect(requests[0].images[0].mediaType).toBe('image/jpeg')
    expect(text(id, 1)).toContain("\\int f'(x)")
    expect(text(id, 2)).toContain('beach at sunset')
    expect(Object.fromEntries(library.pageReads(id))).toEqual({ 1: 'vision', 2: 'read', 3: 'read' })
    expect(seen.at(-1)).toEqual([3, 3])
    // Stored once: a second run asks nothing.
    await reader(fakePdf(embedded, recognised)).read(id, () => undefined)
    expect(requests).toHaveLength(1)
  })

  it('a page the model cannot read keeps its recognised text', async () => {
    reply = () => {
      throw new Error('made-up outage')
    }
    const id = fileWith([TITLE_20])
    await reader(fakePdf([TITLE_20], [FORMULA_READ])).read(id, () => undefined)
    expect(text(id, 1)).toBe(FORMULA_READ)
    expect(library.pageReads(id).get(1)).toBe('failed')
  })

  it('stops asking the model after three failures in a row', async () => {
    reply = () => ''
    const pages = Array.from({ length: 6 }, () => TITLE_20)
    const id = fileWith(pages)
    await reader(
      fakePdf(
        pages,
        pages.map(() => FORMULA_READ)
      )
    ).read(id, () => undefined)
    expect(requests).toHaveLength(3)
    expect([...library.pageReads(id).values()].filter((s) => s === 'skipped')).toHaveLength(3)
  })

  it('with the switch off, formula pages wait; turned on, they are read', async () => {
    const id = fileWith([TITLE_20, ''])
    const pdf = fakePdf([TITLE_20, ''], [FORMULA_READ, ''])
    await reader(pdf, false).read(id, () => undefined)
    expect(requests).toHaveLength(0)
    expect(text(id, 1)).toBe(FORMULA_READ)
    expect(library.pageReads(id).get(1)).toBe('skipped')
    await reader(pdf, true).read(id, () => undefined)
    expect(requests).toHaveLength(1)
    expect(library.pageReads(id).get(1)).toBe('vision')
  })

  it('the background recognition never overwrites a page read from its picture', async () => {
    const id = fileWith([TITLE_20])
    library.addScans(id, [1])
    await reader(fakePdf([TITLE_20], [FORMULA_READ])).read(id, () => undefined)
    expect(library.nextScanRun(4)).toBeNull()
  })

  it('stops between pages when he changes the file', async () => {
    const id = fileWith([TITLE_20, TITLE_20])
    const done = await reader(fakePdf([TITLE_20, TITLE_20], [FORMULA_READ, FORMULA_READ])).read(
      id,
      () => undefined,
      () => true
    )
    expect(done).toBe(false)
    expect(requests).toHaveLength(0)
  })
})

const BIN = join(__dirname, '../../resources/bin/lc-pdftext')
const canRun = process.platform === 'darwin' && existsSync(BIN)

// The real PDFKit helper on made-up PDFs: text-only, picture-only, a titled picture slide of
// exactly 20 letters, and a formula drawn as a picture. The vision model is still a stand-in.
describe.skipIf(!canRun)('PictureReader with the real helper', { timeout: 60_000 }, () => {
  const pdf = new PdfText(BIN)

  /** A picture of some made-up lines of text (drawn from a text PDF, so it has no text layer). */
  async function picture(lines: string): Promise<{ jpeg: Buffer; width: number; height: number }> {
    const src = join(tmp, `src-${Math.random().toString(36).slice(2)}.pdf`)
    writeFileSync(src, makePdf([lines]))
    const jpg = `${src}.jpg`
    const size = await pdf.render(src, 1, jpg, 1400)
    return { jpeg: readFileSync(jpg), ...size }
  }

  it('reads a made-up picture deck from its pictures and asks the model about the formula', async () => {
    const formula = await picture('F(x) = x^2 + 3x, so dF/dx = 2x + 3')
    const photo = await picture('A calm made-up harbour with small boats')
    const deck = join(tmp, 'deck.pdf')
    writeFileSync(
      deck,
      makeSlidesPdf([
        { title: TITLE_20, image: formula },
        { image: photo },
        { title: 'Made-up summary' }
      ])
    )
    const id = library.upsertFile('', { path: deck, size: 1, mtimeMs: 1 })
    library.addPages(id, await pdf.pages(deck, 1, 3))
    library.setFileIndexed(id, 3)
    await new PictureReader({
      library,
      pdf,
      backend,
      visionOn: () => true,
      tempDir: tmp
    }).read(id, () => undefined)
    const reads = library.pageReads(id)
    expect(reads.size).toBe(3)
    expect(reads.get(1)).toBe('vision')
    expect(requests).toHaveLength(1)
    expect(text(id, 1)).toContain("\\int f'(x)")
    // The photo's words were only in the picture: recognition found them, no model needed.
    expect(reads.get(2)).toBe('read')
    expect(text(id, 2).toLowerCase()).toContain('harbour')
  })

  it('leaves a made-up text-only PDF as it is', async () => {
    const notes = join(tmp, 'notes.pdf')
    writeFileSync(notes, makePdf([PROSE, PROSE]))
    const id = library.upsertFile('', { path: notes, size: 1, mtimeMs: 1 })
    library.setFileIndexed(id, 2)
    await new PictureReader({
      library,
      pdf,
      backend,
      visionOn: () => true,
      tempDir: tmp
    }).read(id, () => undefined)
    expect(library.pageReads(id).size).toBe(0)
    expect(requests).toHaveLength(0)
  })
})
