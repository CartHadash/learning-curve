/**
 * Writes the look's colours and fonts (src/shared/look.ts) into the two stylesheets that carry
 * them: the app's tokens.css and the visual kit's kit.css. Run it with `npm run look` after a
 * change to the formulas; a test fails until you do.
 *
 * Node reads the TypeScript file directly, which needs Node 23.6 or newer.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
let look
try {
  look = await import('../../src/shared/look.ts')
} catch (error) {
  console.error('Could not read src/shared/look.ts. This script needs Node 23.6 or newer.')
  throw error
}

for (const [file, css] of [
  ['src/renderer/src/styles/tokens.css', look.lookCss()],
  ['src/visual-kit/kit.css', look.kitCss()]
]) {
  const path = join(root, file)
  let text = readFileSync(path, 'utf8')
  text = look.writeBetween(text, 'look', css.light)
  text = look.writeBetween(text, 'look-dark', css.dark)
  writeFileSync(path, text)
  console.log(`wrote the look into ${file}`)
}
