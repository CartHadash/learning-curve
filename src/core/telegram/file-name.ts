/**
 * The name a PDF from Telegram is saved under: the name it was sent with (Telegram's document
 * `file_name`), made safe, so the file pipeline can guess its kind and pair a markscheme with its
 * paper by name.
 */

const NAME_MAX = 120
const PDF = /\.pdf$/i

export function safeFileName(name: string | null, fallback: string): string {
  let base = (name ?? '').split(/[/\\]/).pop() ?? ''
  base = base
    // Control characters (a newline, a NUL) never belong in a file name.
    .split('')
    .filter((c) => c.charCodeAt(0) > 0x1f && c.charCodeAt(0) !== 0x7f)
    .join('')
    .replace(/:/g, '-')
    .replace(/^[.\s]+/, '')
    .trim()
  const stem = base.replace(PDF, '').trim()
  if (!stem) base = fallback
  if (!PDF.test(base)) base = `${base}.pdf`
  if (base.length > NAME_MAX) {
    const ending = /\.pdf$/i.exec(base)![0]
    base = `${base.slice(0, NAME_MAX - ending.length).trimEnd()}${ending}`
  }
  return base
}

/** The name, or "name (2).pdf", "name (3).pdf"… when it is taken. */
export function uniqueName(name: string, taken: (name: string) => boolean): string {
  if (!taken(name)) return name
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const ending = dot > 0 ? name.slice(dot) : ''
  for (let n = 2; ; n++) {
    const next = `${stem} (${n})${ending}`
    if (!taken(next)) return next
  }
}
