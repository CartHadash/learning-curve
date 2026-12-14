/**
 * Draws one Mermaid diagram to an SVG string. Mermaid is large, so it is loaded the first time a
 * diagram appears rather than when the app starts.
 */
import { mermaidConfig, readTokens } from './mermaid-theme'

let counter = 0

export async function renderMermaid(source: string): Promise<string> {
  const { default: mermaid } = await import('mermaid')
  // Re-initialised each time so a diagram drawn after a day/night switch picks up the new colours.
  mermaid.initialize(mermaidConfig(readTokens()))
  const id = `lc-diagram-${++counter}`
  try {
    const { svg } = await mermaid.render(id, source)
    return svg
  } finally {
    // Mermaid draws in a scratch element at the end of the page and, when the source cannot be
    // read, can leave it (and its "Syntax error" picture) there. Nothing of ours stays behind.
    for (const el of document.querySelectorAll(`#${id}, #d${id}, #i${id}`)) el.remove()
  }
}
