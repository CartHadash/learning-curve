// Keeps API keys out of anything shown or logged.
const HIDDEN = '[key hidden]'

export function scrub(text: string, secrets: readonly string[]): string {
  let out = text
  for (const s of secrets) {
    if (s.length >= 8) out = out.split(s).join(HIDDEN)
  }
  return out
    .replace(/Bearer\s+[^\s"',;]+/g, `Bearer ${HIDDEN}`)
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, HIDDEN)
    .replace(/\bAIza[0-9A-Za-z_-]{20,}/g, HIDDEN)
}
