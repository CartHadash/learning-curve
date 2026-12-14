/**
 * `npm run check:visuals`: tries visuals in real hidden windows, under Electron, and exits 1 on any
 * surprise. `npm run check:visuals -- <page.html> [facts]` tries one finished page instead, and
 * `-- --shots <folder>` also saves a picture of every good page, light and dark.
 */
import { app, BrowserWindow, nativeTheme, protocol } from 'electron'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkVisual } from '../../src/core/engine/visual-check'
import { visualPage } from '../../src/main/engine/visual-page'
import { hiddenPage, type HiddenPage } from '../../src/main/visuals/check-window'
import { DEMO_SCHEME, serveDemo } from '../../src/main/visuals/demo-protocol'
import { extractVisualCode } from '../../src/core/engine/demo'
import { VISUAL_SKILL_IDS } from '../../src/core/engine/visual-skill'
import { visualSkill } from '../../src/main/engine/visual-skills'
import { BAD, GOOD as PARTS, type Fixture } from './fixtures'

/** Pages that must pass: one for each part, and the example in each skill. */
const GOOD: Fixture[] = [
  ...PARTS,
  ...VISUAL_SKILL_IDS.map((id) => ({
    name: `example-${id}`,
    js: extractVisualCode(visualSkill(id).body)!.js,
    facts: 2
  }))
]

const scratch = mkdtempSync(join(tmpdir(), 'lc-visuals-'))
app.setPath('userData', scratch)
app.dock?.hide()
protocol.registerSchemesAsPrivileged([DEMO_SCHEME])
// Closing a hidden window must not end the run between two pages.
app.on('window-all-closed', () => undefined)

let failed = 0
const result = (name: string, problem = ''): void => {
  if (problem) failed++
  console.log(`${problem ? 'FAIL' : 'ok  '} ${name}${problem ? `: ${problem}` : ''}`)
}
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const page = (js: string): string =>
  visualPage({ title: 'Fixture', code: { js, css: '' }, language: 'en' })

async function fixtures(): Promise<void> {
  for (const f of [...GOOD, ...BAD]) {
    const found = await checkVisual(page(f.js), hiddenPage(), { facts: f.facts })
    const said = found.join(' | ')
    if (!f.problem) result(f.name, said)
    else
      result(
        f.name,
        f.problem.test(found.join('\n')) ? '' : `expected ${f.problem}, got: ${said || 'nothing'}`
      )
  }
}

/** Presses, moves and lets go the way a hand does, through the browser's own input. */
async function drag(p: HiddenPage, from: string, to: string): Promise<void> {
  const middle = (at: string): Promise<{ x: number; y: number }> =>
    p.call(`(() => { const b = document.querySelector('${at}').getBoundingClientRect()
      return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) } })()`)
  const [a, b] = [await middle(from), await middle(to)]
  const send = (type: 'mouseDown' | 'mouseMove' | 'mouseUp', x: number, y: number): void =>
    p.win.webContents.sendInputEvent({
      type,
      x,
      y,
      button: 'left',
      clickCount: 1,
      modifiers: type === 'mouseUp' ? [] : ['leftbuttondown']
    })
  send('mouseMove', a.x, a.y)
  send('mouseDown', a.x, a.y)
  for (let i = 1; i <= 6; i++) {
    send(
      'mouseMove',
      Math.round(a.x + ((b.x - a.x) * i) / 6),
      Math.round(a.y + ((b.y - a.y) * i) / 6)
    )
    await wait(15)
  }
  send('mouseUp', b.x, b.y)
  await wait(50)
}

const picked =
  "[...document.querySelectorAll('td[aria-selected=true]')].map((c) => c.textContent).join()"

async function realDrag(): Promise<void> {
  const p = hiddenPage()
  try {
    await p.open(page(GOOD[0].js))
    const cell = (r: number, c: number): string => `td[data-r="${r}"][data-c="${c}"]`
    await drag(p, cell(1, 1), cell(2, 3))
    const got = await p.call<string>(picked)
    result(
      'a real drag picks the rectangle',
      got === '6,7,8,11,12,13' ? '' : `picked ${got || 'nothing'}`
    )
    await drag(p, cell(1, 1), cell(1, 1))
    const one = await p.call<string>(picked)
    result('a real click drops one cell', one === '7,8,11,12,13' ? '' : `picked ${one}`)
  } finally {
    p.close()
  }
}

const LOADED =
  "document.fonts.ready.then(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family + ' ' + f.weight).join())"

async function fonts(): Promise<void> {
  const p = hiddenPage()
  try {
    await p.open(page(GOOD[0].js))
    const got = await p.call<string>(LOADED)
    result(
      'the fonts load',
      /Golos Text/.test(got) && /Plex Mono/.test(got) ? '' : `loaded: ${got || 'none'}`
    )
  } finally {
    p.close()
  }
}

/** A visual in a lesson that starts looping after a click must not freeze the lesson around it. */
async function loopInALesson(): Promise<void> {
  const pages: Record<string, string> = {
    loop: page(
      "visual({ compute: () => 1, draw: (ui) => ui.text('t', 'x') }); setTimeout(() => { while (true) {} }, 300)"
    ),
    fine: page(GOOD[0].js)
  }
  protocol.handle('lc-demo', (req) => serveDemo(req.url, (id) => pages[id] ?? null))
  const host = join(scratch, 'lesson.html')
  const frame = (id: string): string =>
    `<iframe id="${id}" sandbox="allow-scripts" src="lc-demo://${id}/"></iframe>`
  const listen = '<script>heights = []; onmessage = (e) => heights.push(e.data)</script>'
  writeFileSync(host, `<!doctype html>${listen}<button>b</button>${frame('loop')}${frame('fine')}`)
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } })
  let stopped = false
  await win.loadFile(host)
  await wait(1200) // by now the frame is looping
  const answer = await Promise.race([
    win.webContents.executeJavaScript('document.querySelectorAll("iframe").length'),
    wait(1000).then(() => ((stopped = true), 0))
  ])
  result(
    'a looping visual leaves the lesson usable',
    !stopped && answer === 2 ? '' : 'the lesson froze'
  )
  const fine = win.webContents.mainFrame.frames.find((f) => f.url.startsWith('lc-demo://fine'))
  const ready = await Promise.race([
    fine?.executeJavaScript('__visual.ready') ?? Promise.resolve(false),
    wait(1000).then(() => 'frozen')
  ])
  // Worth knowing, not a fault: two visuals in one lesson may share one process.
  console.log(
    `note another visual in the same lesson, while one loops: ${ready === true ? 'works' : ready}`
  )
  const loaded = String(await fine?.executeJavaScript(LOADED))
  result(
    'fonts inside a sandboxed frame',
    /Golos Text/.test(loaded) ? '' : `loaded: ${loaded || 'none'}`
  )
  const heights = await win.webContents.executeJavaScript('JSON.stringify(heights)')
  result(
    'a sandboxed page tells the lesson its height',
    /"type":"lc-visual-height","height":[1-9]/.test(String(heights)) ? '' : `heard ${heights}`
  )
  win.webContents.forcefullyCrashRenderer()
  win.destroy()
}

async function shots(folder: string): Promise<void> {
  mkdirSync(folder, { recursive: true })
  for (const theme of ['light', 'dark'] as const) {
    nativeTheme.themeSource = theme
    for (const f of GOOD)
      for (const px of [640, 380]) {
        const p = hiddenPage()
        await p.open(page(f.js))
        await p.width(px)
        await p.call('document.fonts.ready.then(() => 1)')
        const save = async (name: string): Promise<void> => {
          const h = await p.call<number>(
            "Math.ceil(document.querySelector('main').getBoundingClientRect().height)"
          )
          p.win.setContentSize(px, h)
          await wait(150)
          const image = await p.win.webContents.capturePage()
          writeFileSync(join(folder, `${f.name}-${px}-${theme}-${name}.png`), image.toPNG())
        }
        await save('1-open')
        if (await p.call<boolean>('__visual.steps > 1')) {
          await p.call('void __visual.goto(1)')
          await save('2-next-step')
        }
        await p.call('void __visual.reveal()')
        await save('3-answered')
        p.close()
      }
  }
}

async function run(args: string[]): Promise<void> {
  const i = args.indexOf('--shots')
  if (i >= 0) return shots(args[i + 1])
  if (args[0]) {
    const found = await checkVisual(readFileSync(args[0], 'utf8'), hiddenPage(), {
      facts: Number(args[1] ?? 1)
    })
    return result(args[0], found.join(' | '))
  }
  await fixtures()
  await realDrag()
  await fonts()
  await loopInALesson()
}

void app.whenReady().then(async () => {
  // Everything after "--" that check.mjs passed on.
  const args = JSON.parse(process.env.LC_VISUAL_ARGS ?? '[]') as string[]
  await run(args).catch((e) => result('the check itself', String(e)))
  console.log(failed ? `${failed} failed` : 'all as expected')
  app.exit(failed ? 1 : 0)
})
