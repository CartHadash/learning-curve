/* eslint-disable @typescript-eslint/explicit-function-return-type -- a plain JavaScript build script */
/**
 * Turns the icon SVGs from draw.mjs into the app's icon files (app icon design 2026-12-03):
 * build/icon.icns (macOS), build/icon.png (1024, from which electron-builder makes the other
 * platforms' icons) and resources/icon.png (512, the window icon on Linux and the Dock icon in
 * dev runs). Run under Electron, which draws each SVG in a hidden window and captures it, then
 * macOS's own iconutil packs the .icns. `npm run icon` runs draw.mjs and then this.
 */
import { app, BrowserWindow } from 'electron'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hasInkAtCentre } from './pixels.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const FULL = readFileSync(join(root, 'build/icon/icon.svg'))
/** The heavier drawing, for 16 and 32 px, where thin lines and small dots are lost first. */
const SMALL = readFileSync(join(root, 'build/icon/icon-small.svg'))

/** Every slot of a macOS .iconset: file name, pixel size and which drawing it uses. */
const SLOTS = [
  ['icon_16x16.png', 16, SMALL],
  ['icon_16x16@2x.png', 32, SMALL],
  ['icon_32x32.png', 32, SMALL],
  ['icon_32x32@2x.png', 64, FULL],
  ['icon_128x128.png', 128, FULL],
  ['icon_128x128@2x.png', 256, FULL],
  ['icon_256x256.png', 256, FULL],
  ['icon_256x256@2x.png', 512, FULL],
  ['icon_512x512.png', 512, FULL],
  ['icon_512x512@2x.png', 1024, FULL]
]

async function draw(win, svg, size) {
  win.setContentSize(size, size)
  const img = `data:image/svg+xml;base64,${svg.toString('base64')}`
  const page = `<!doctype html><style>html,body{margin:0;background:transparent;overflow:hidden}</style><img src="${img}" width="${size}" height="${size}">`
  await win.loadURL(`data:text/html;base64,${Buffer.from(page).toString('base64')}`)
  await win.webContents.executeJavaScript('document.images[0].decode()')
  // The offscreen frame paints a moment later: try until the capture shows the drawing.
  for (let tries = 0; tries < 40; tries++) {
    await new Promise((r) => setTimeout(r, 100))
    const shot = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size })
    const pic = shot.resize({ width: size, height: size, quality: 'best' })
    if (shot.getSize().width >= size && hasInkAtCentre(pic.toBitmap(), size, size))
      return pic.toPNG()
  }
  throw new Error(`the ${size} px drawing never appeared (blank capture)`)
}

async function main() {
  app.dock?.hide()
  const win = new BrowserWindow({
    show: false,
    frame: false,
    transparent: true,
    useContentSize: true,
    width: 1024,
    height: 1024,
    webPreferences: { offscreen: true }
  })
  win.webContents.setFrameRate(10)
  const set = join(root, 'build/icon.iconset')
  rmSync(set, { recursive: true, force: true })
  mkdirSync(set)
  const out = {}
  for (const [name, size, svg] of SLOTS) {
    out[name] = await draw(win, svg, size)
    writeFileSync(join(set, name), out[name])
  }
  execFileSync('/usr/bin/iconutil', ['-c', 'icns', set, '-o', join(root, 'build/icon.icns')])
  rmSync(set, { recursive: true, force: true })
  writeFileSync(join(root, 'build/icon.png'), out['icon_512x512@2x.png'])
  writeFileSync(join(root, 'resources/icon.png'), out['icon_512x512.png'])
  console.log('wrote build/icon.icns, build/icon.png (1024) and resources/icon.png (512)')
}

app
  .whenReady()
  .then(main)
  .then(
    () => app.exit(0),
    (e) => {
      console.error(`Could not make the icon files: ${e instanceof Error ? e.message : e}`)
      app.exit(1)
    }
  )
