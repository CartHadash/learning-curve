// @vitest-environment node
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'electron-vite'
import { afterAll, expect, it } from 'vitest'

const outDir = mkdtempSync(join(tmpdir(), 'lc-main-bundle-'))
afterAll(() => rmSync(outDir, { recursive: true, force: true }))

/**
 * Packages stay outside the main bundle and are loaded with require(), which runs a file as code.
 * A font loaded that way stops the app from opening, and only the real bundle can show it.
 */
it('the main bundle never loads a font or another asset as code', async () => {
  const mode = process.env.NODE_ENV
  await build({ logLevel: 'silent', build: { outDir, emptyOutDir: true } })
  process.env.NODE_ENV = mode
  const dir = join(outDir, 'main')
  const code = readdirSync(dir)
    .filter((f) => f.endsWith('.js'))
    .map((f) => readFileSync(join(dir, f), 'utf8'))
    .join('\n')
  expect(code).toContain('lc-demo')
  expect(code.match(/require\("[^"]*\.(woff2?|css|png|svg|md)(\?[^"]*)?"\)/g) ?? []).toEqual([])
}, 60_000)
