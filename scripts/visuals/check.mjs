/** Bundles main.ts (so `?raw` files work) and runs it under Electron. See main.ts. */
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import electron from 'electron'
import { build } from 'vite'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const outDir = join(root, 'node_modules/.cache/check-visuals')

await build({
  root,
  configFile: false,
  logLevel: 'warn',
  build: {
    ssr: join(root, 'scripts/visuals/main.ts'),
    outDir,
    emptyOutDir: true,
    target: 'node22',
    rollupOptions: { external: ['electron'], output: { format: 'cjs', entryFileNames: 'main.cjs' } }
  }
})
const run = spawnSync(String(electron), [join(outDir, 'main.cjs')], {
  stdio: 'inherit',
  env: { ...process.env, LC_VISUAL_ARGS: JSON.stringify(process.argv.slice(2)) },
  timeout: 5 * 60_000
})
process.exit(run.status ?? 1)
