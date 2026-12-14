/**
 * Writes a minimal valid PDF with one line of text per page, for tests. Never use the learner's real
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
    const safe = text.replace(/[\\()]/g, (c) => `\\${c}`)
    const stream = `BT /F1 14 Tf 72 720 Td (${safe}) Tj ET`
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
