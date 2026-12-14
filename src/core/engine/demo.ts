/**
 * Interactive visuals (once called demos): one web page per visual. It runs in a sandboxed frame
 * served from its own address, under this policy: its own inline code and styles, the app's fonts,
 * no network, no outside files, and no storage (`sandbox`, so that the hidden check, which opens
 * the page on its own, shuts it in as tightly as the lesson's frame does).
 */

export const DEMO_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data: lc-demo:',
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  'sandbox allow-scripts'
].join('; ')

/** Longest script or stylesheet taken from a builder's reply, in characters. */
export const MAX_VISUAL_CODE_CHARS = 60_000

/** The script, and the styles if any, in the builder's reply; null without a usable script. */
export function extractVisualCode(reply: string): { js: string; css: string } | null {
  const blocks = (lang: string): string[] =>
    [...reply.matchAll(new RegExp(`^\`\`\`(?:${lang})[ \\t]*\\n([\\s\\S]*?)\\n\`\`\``, 'gim'))].map(
      (m) => m[1].trim()
    )
  const longest = (all: string[]): string =>
    all.reduce((best, b) => (b.length > best.length ? b : best), '')
  const js = longest(blocks('js|javascript'))
  const css = longest(blocks('css'))
  if (!js || js.length > MAX_VISUAL_CODE_CHARS || css.length > MAX_VISUAL_CODE_CHARS) return null
  return { js, css }
}
