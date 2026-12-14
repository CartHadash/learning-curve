/**
 * lc-demo://<id>/ serves a visual's page under its strict policy, and lc-demo://kit/<font>.woff2
 * the app's fonts. The lesson and the hidden check use this same handler, so a page is tried under
 * exactly the rules it will be shown with.
 */
import { DEMO_CSP } from '../../core/engine/demo'
import type { KitLook } from '../../shared/look'
import { kitFont } from './kit-fonts'

/** corsEnabled: a sandboxed page has no origin of its own, so it may only load fonts with CORS. */
export const DEMO_SCHEME = {
  scheme: 'lc-demo',
  privileges: { standard: true, secure: true, corsEnabled: true }
}

export function serveDemo(url: string, html: (id: string) => string | null): Response {
  const { hostname, pathname } = new URL(url)
  if (hostname === 'kit') {
    const font = kitFont(/^\/([a-z0-9-]+)\.woff2$/.exec(pathname)?.[1] ?? '')
    if (!font) return new Response('Not found', { status: 404 })
    return new Response(new Uint8Array(font), {
      headers: { 'content-type': 'font/woff2', 'access-control-allow-origin': '*' }
    })
  }
  const page = html(hostname)
  if (!page) return new Response('Not found', { status: 404 })
  return new Response(page, {
    headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': DEMO_CSP }
  })
}

/**
 * Tells a visual's page the learner's look as it is served: a first line of script that leaves
 * the numbers and the font's name where the kit reads them, before anything is drawn. The page
 * itself is stored without a look, so an old lesson opens in today's colours.
 */
export function withLook(html: string, look: KitLook): string {
  const at = html.indexOf('<head>')
  if (at < 0) return html
  const cut = at + '<head>'.length
  return `${html.slice(0, cut)}<script>window.LC_LOOK = ${JSON.stringify(look)}</script>${html.slice(cut)}`
}
