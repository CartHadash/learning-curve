/**
 * Writes a minimal valid PDF with a line of text per page (or several, split on newlines), for tests. Never use the learner's real
 * files in tests (CLAUDE.md rule 5): every sample PDF is generated here.
 */
export function makePdf(pages: string[]): Buffer {
  const objects: string[] = []
  const pageIds = pages.map((_, i) => 3 + i * 2)
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>'
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`
  const fontId = 3 + pages.length * 2
  pages.forEach((text, i) => {
    const pageId = pageIds[i]
    // Each line of `text` is a printed line (one line is the usual case).
    const shown = text
      .split('\n')
      .map((line) => `(${line.replace(/[\\()]/g, (c) => `\\${c}`)}) Tj`)
      .join(' T* ')
    const stream = `BT /F1 14 Tf 16 TL 72 720 Td ${shown} ET`
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${pageId + 1} 0 R ` +
      `/Resources << /Font << /F1 ${fontId} 0 R >> >> >>`
    objects[pageId + 1] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`
  })
  objects[fontId] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'

  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = Buffer.byteLength(out)
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`
  }
  const xref = Buffer.byteLength(out)
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`
  for (let id = 1; id < objects.length; id++)
    out += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}

/**
 * Writes a one-page PDF that is nothing but a JPEG picture: a "scanned" page with no text layer,
 * like a photographed worksheet. The JPEG goes in as is (DCTDecode), so no image library is needed.
 */
export function makeImagePdf(jpeg: Buffer, width: number, height: number): Buffer {
  const content = 'q 612 0 0 792 0 0 cm /Im1 Do Q'
  const parts: Buffer[] = []
  const offsets: number[] = []
  let length = 0
  const push = (b: Buffer): void => {
    parts.push(b)
    length += b.length
  }
  const obj = (id: number, head: string, stream?: Buffer): void => {
    offsets[id] = length
    if (!stream) return push(Buffer.from(`${id} 0 obj\n${head}\nendobj\n`, 'latin1'))
    push(Buffer.from(`${id} 0 obj\n${head}\nstream\n`, 'latin1'))
    push(stream)
    push(Buffer.from('\nendstream\nendobj\n', 'latin1'))
  }
  push(Buffer.from('%PDF-1.4\n', 'latin1'))
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  obj(
    3,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /XObject << /Im1 5 0 R >> >> >>'
  )
  obj(4, `<< /Length ${content.length} >>`, Buffer.from(content, 'latin1'))
  obj(
    5,
    `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`,
    jpeg
  )
  const xref = length
  let tail = `xref\n0 6\n0000000000 65535 f \n`
  for (let id = 1; id <= 5; id++) tail += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`
  tail += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  push(Buffer.from(tail, 'latin1'))
  return Buffer.concat(parts)
}

/** One made-up slide: a line of title text, a picture under it, or both. */
export interface SlideSpec {
  title?: string
  image?: { jpeg: Buffer; width: number; height: number }
}

/**
 * Writes a PDF of slides, each with an optional title (real text) over an optional picture (a JPEG
 * with no text layer): like a lecture deck whose formulas and graphs are drawn, not typed.
 */
export function makeSlidesPdf(slides: SlideSpec[]): Buffer {
  const parts: Buffer[] = []
  const offsets: number[] = []
  let length = 0
  const push = (b: Buffer): void => {
    parts.push(b)
    length += b.length
  }
  const obj = (id: number, head: string, stream?: Buffer): void => {
    offsets[id] = length
    if (!stream) return push(Buffer.from(`${id} 0 obj\n${head}\nendobj\n`, 'latin1'))
    push(Buffer.from(`${id} 0 obj\n${head}\nstream\n`, 'latin1'))
    push(stream)
    push(Buffer.from('\nendstream\nendobj\n', 'latin1'))
  }
  // Ids: 1 catalog, 2 pages, 3 font, then three per slide (page, contents, image).
  const pageId = (i: number): number => 4 + i * 3
  push(Buffer.from('%PDF-1.4\n', 'latin1'))
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  obj(
    2,
    `<< /Type /Pages /Kids [${slides.map((_, i) => `${pageId(i)} 0 R`).join(' ')}] /Count ${slides.length} >>`
  )
  obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  slides.forEach((s, i) => {
    const id = pageId(i)
    const safe = (s.title ?? '').replace(/[\\()]/g, (c) => `\\${c}`)
    const content = [
      s.image ? 'q 540 0 0 405 36 300 cm /Im1 Do Q' : '',
      s.title ? `BT /F1 28 Tf 36 740 Td (${safe}) Tj ET` : ''
    ]
      .filter(Boolean)
      .join('\n')
    const resources = [
      s.title ? '/Font << /F1 3 0 R >>' : '',
      s.image ? `/XObject << /Im1 ${id + 2} 0 R >>` : ''
    ].join(' ')
    obj(
      id,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${id + 1} 0 R /Resources << ${resources} >> >>`
    )
    obj(id + 1, `<< /Length ${content.length} >>`, Buffer.from(content, 'latin1'))
    if (s.image)
      obj(
        id + 2,
        `<< /Type /XObject /Subtype /Image /Width ${s.image.width} /Height ${s.image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${s.image.jpeg.length} >>`,
        s.image.jpeg
      )
    else obj(id + 2, '<< >>')
  })
  const count = 4 + slides.length * 3
  const xref = length
  let tail = `xref\n0 ${count}\n0000000000 65535 f \n`
  for (let id = 1; id < count; id++) tail += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`
  tail += `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  push(Buffer.from(tail, 'latin1'))
  return Buffer.concat(parts)
}
