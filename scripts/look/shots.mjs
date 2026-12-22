/* eslint-disable @typescript-eslint/explicit-function-return-type -- a plain JavaScript tool */
/**
 * Pictures of the main screens, light and dark, from a hidden development copy of the app: the
 * before and after of design work. It opens a copy of a profile of made-up lessons, kept out of git
 * in .cache/design/profile-dev, and calls no AI. Run `npx electron-vite build` first, then
 * `node scripts/look/shots.mjs <folder for the pictures> [width] [height]`.
 */
import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = fileURLToPath(new URL('../..', import.meta.url))
const PROFILE = join(REPO, '.cache/design/profile-dev')
const [, , folder, width = '1380', height = '880'] = process.argv
if (!folder || !existsSync(PROFILE)) {
  console.error(folder ? `No profile at ${PROFILE}` : 'Say where the pictures go.')
  process.exit(1)
}
const out = resolve(folder)
mkdirSync(out, { recursive: true })
const tmp = mkdtempSync(join(tmpdir(), 'lc-shots-'))
// A development copy adds "-dev" to its data folder's name.
cpSync(PROFILE, join(tmp, 'data-dev'), { recursive: true })
const env = Object.fromEntries(
  Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC|ELECTRON_RUN)/.test(k))
)
const port = 9400 + Math.floor(Math.random() * 400)
const app = spawn(
  join(REPO, 'node_modules/.bin/electron'),
  ['.', '--background', `--user-data-dir=${join(tmp, 'data')}`, `--remote-debugging-port=${port}`],
  { cwd: REPO, env, stdio: 'ignore' }
)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let ws
for (let i = 0; i < 40 && !ws; i++) {
  await sleep(400)
  try {
    const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
    const page = pages.find((p) => p.type === 'page')
    if (page) {
      ws = new WebSocket(page.webSocketDebuggerUrl)
      await new Promise((r) => (ws.onopen = r))
    }
  } catch {
    // not up yet: try again
  }
}
if (!ws) {
  app.kill()
  throw new Error('The app did not open.')
}
let last = 0
const waiting = new Map()
ws.onmessage = (e) => {
  const m = JSON.parse(e.data)
  waiting.get(m.id)?.(m.result)
}
const send = (method, params = {}) =>
  new Promise((r) => {
    waiting.set(++last, r)
    ws.send(JSON.stringify({ id: last, method, params }))
  })
/** Presses the first control whose name starts with `name`. */
const press = async (name, wait = 900) => {
  const r = await send('Runtime.evaluate', {
    returnByValue: true,
    expression: `(() => {
      const b = [...document.querySelectorAll('button,a,summary')].find((b) =>
        (b.getAttribute('aria-label') || b.textContent).trim().startsWith(${JSON.stringify(name)}))
      b?.click()
      return !!b
    })()`
  })
  if (!r.result.value) console.log(`no control called "${name}"`)
  await sleep(wait)
}
const shot = async (name) => {
  const { data } = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(out, `${name}.png`), Buffer.from(data, 'base64'))
}

await send('Emulation.setDeviceMetricsOverride', {
  width: Number(width),
  height: Number(height),
  deviceScaleFactor: 1,
  mobile: false
})
for (const theme of ['light', 'dark']) {
  await send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: theme }]
  })
  await sleep(1500)
  for (const [control, name] of [
    ['Learn', 'home'],
    ['Deadlines', 'deadlines'],
    ['Graph', 'graph'],
    ['Papers', 'papers'],
    ['Subjects', 'subjects'],
    ['Settings', 'settings'],
    ['Derivatives as rate of change', 'lesson'],
    ['Totalling sales from a file', 'project']
  ]) {
    await press(control, 1300)
    await shot(`${theme}-${name}`)
  }
  await press('Project files', 1300)
  await shot(`${theme}-project-panel`)
  await press('Project files')
}
console.log(`Pictures in ${out}`)
app.kill()
await sleep(800)
rmSync(tmp, { recursive: true, force: true })
process.exit(0)
