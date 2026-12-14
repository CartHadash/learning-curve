/**
 * Reads the Markdown files that carry a short header (personas and visual skills): `---`, lines of
 * `key: value`, `---`, then the instructions. Returns null when there is no header.
 */
export function readMdHeader(raw: string): { fields: Map<string, string>; body: string } | null {
  const text = raw.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '')
  const m = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)([\s\S]*)$/.exec(text)
  if (!m) return null
  const fields = new Map<string, string>()
  for (const line of m[1].split('\n')) {
    const kv = /^\s*([A-Za-z]+)\s*:(.*)$/.exec(line)
    if (kv) fields.set(kv[1].toLowerCase(), kv[2].trim())
  }
  return { fields, body: m[2].trim() }
}
