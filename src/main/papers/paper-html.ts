/**
 * A paper (or its markscheme) as a self-contained HTML page for printing to PDF: exam-like
 * layout, marks in brackets per part, maths drawn as MathML by KaTeX (Chromium renders MathML
 * itself, so no fonts or styles need to travel with it). Every bit of text is escaped.
 */
import katex from 'katex'
import type { Paper, PaperQuestion } from '../../core/papers/types'

const escape = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Text with $…$ and $$…$$ maths, as safe HTML. */
export function richText(text: string): string {
  return text
    .split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g)
    .map((piece) => {
      const display = piece.startsWith('$$') && piece.endsWith('$$') && piece.length > 4
      const inline = !display && piece.startsWith('$') && piece.endsWith('$') && piece.length > 2
      if (!display && !inline) return escape(piece).replace(/\n/g, '<br>')
      const tex = display ? piece.slice(2, -2) : piece.slice(1, -1)
      try {
        return katex.renderToString(tex, {
          output: 'mathml',
          displayMode: display,
          throwOnError: true
        })
      } catch {
        return escape(piece)
      }
    })
    .join('')
}

/** Only our own JPEG data pictures go into the page: never an address it would have to fetch. */
const JPEG_DATA = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/

const total = (qs: PaperQuestion[]): number =>
  qs.reduce((n, q) => n + q.parts.reduce((m, p) => m + p.marks, 0), 0)

export function paperHtml(
  paper: Paper,
  questions: PaperQuestion[],
  opts: {
    withScheme: boolean
    /**
     * Real questions shown as pictures, by paper question id: their page bands as JPEG data
     * addresses. On the paper they replace the retyped text; the markscheme keeps both.
     */
    pictures?: Record<string, string[]>
  }
): string {
  const body = questions
    .map((q) => {
      const bands = (opts.pictures?.[q.id] ?? []).filter((src) => JPEG_DATA.test(src))
      const pictures = bands
        .map((src) => `<img class="picture" src="${src}" alt="Question ${q.position}">`)
        .join('')
      if (bands.length && !opts.withScheme) {
        const source = q.source ? `<div class="source">${escape(q.source)}</div>` : ''
        return `<section class="question"><span class="num">${q.position}.</span><div class="body">${source}${pictures}</div></section>`
      }
      const parts = q.parts
        .map((p) => {
          const scheme = opts.withScheme
            ? `<ul class="scheme">${p.scheme
                .map(
                  (s) =>
                    `<li><b>${s.code}${s.code === 'AG' ? '' : s.marks}</b> ${richText(s.text)}</li>`
                )
                .join('')}</ul>`
            : ''
          // Always three cells (label, prompt, marks) so the marks stay in the right column.
          const label = `<span class="label">${q.parts.length > 1 ? `(${escape(p.label)})` : ''}</span>`
          return `<div class="part">${label}<div class="prompt">${richText(p.prompt)}</div><span class="marks">[${p.marks}]</span>${scheme}</div>`
        })
        .join('')
      const source = q.source ? `<div class="source">${escape(q.source)}</div>` : ''
      return `<section class="question"><span class="num">${q.position}.</span><div class="body">${source}${pictures}${parts}</div></section>`
    })
    .join('')
  const kind = opts.withScheme ? 'Markscheme' : `${paper.minutes} minutes`
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escape(paper.title)}</title><style>
  @page { size: A4; margin: 22mm 20mm; }
  body { font-family: 'Iowan Old Style', Georgia, serif; font-size: 12pt; line-height: 1.5; color: #111; }
  header { border-bottom: 1.5px solid #111; padding-bottom: 8px; margin-bottom: 18px; }
  h1 { font-size: 18pt; margin: 0 0 4px; }
  .meta { font-size: 11pt; }
  .question { display: flex; gap: 10px; margin: 0 0 18px; break-inside: avoid; }
  .num { font-weight: 700; min-width: 1.6em; }
  .body { flex: 1; }
  .source { font-size: 9.5pt; font-style: italic; color: #444; margin-bottom: 4px; }
  .part { display: grid; grid-template-columns: auto 1fr auto; gap: 6px 10px; margin-bottom: 10px; }
  .label { font-weight: 600; }
  .marks { font-weight: 600; white-space: nowrap; }
  .scheme { grid-column: 2 / 4; margin: 4px 0 0; padding-left: 18px; font-size: 11pt; }
  .picture { display: block; width: 100%; margin: 0 0 8px; }
  math[display="block"] { margin: 6px 0; }
  </style></head><body><header><h1>${escape(paper.title)}</h1><div class="meta">${escape(paper.subject)}, ${escape(paper.paper)} · ${escape(kind)} · ${paper.calculator ? 'Calculator allowed' : 'No calculator'} · ${total(questions)} marks</div></header>${body}</body></html>`
}
