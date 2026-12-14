/**
 * `npx tsx tests/renderer/literal-text-check.ts <file.tsx>...` prints the hard-coded texts left
 * in the given files (the same scan as no-literal-text.test.ts), and exits 1 if there are any.
 */
import { resolve } from 'node:path'
import { literalTexts } from './literal-text'

let left = 0
for (const f of process.argv.slice(2)) {
  const texts = literalTexts(resolve(f))
  left += texts.length
  for (const t of texts) console.log(`${f}:${t}`)
}
console.log(left === 0 ? 'clean' : `${left} left`)
process.exit(left === 0 ? 0 : 1)
