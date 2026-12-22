/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/explicit-function-return-type -- a CommonJS hook electron-builder loads */
/**
 * electron-builder's afterPack hook: sets Electron's fuses (switches compiled into the Electron
 * binary) in the packed app, before it is signed. They close ways to run other code through the
 * app's own signed binary and its camera and microphone permissions:
 * - RunAsNode off: ELECTRON_RUN_AS_NODE no longer turns the app into a plain Node.js. Nothing in
 *   the app needs it: Claude Code, Codex and the Swift helpers are their own programs, and the
 *   brief's LaunchAgent starts the app normally with --brief.
 * - EnableNodeOptionsEnvironmentVariable off: NODE_OPTIONS is ignored.
 * - EnableNodeCliInspectArguments off: --inspect and friends are ignored.
 * - OnlyLoadAppFromAsar on: the app runs only from app.asar, never from a loose app folder.
 *   Unpacked files (resources/**, Codex) are programs it starts, not app code it loads.
 * Asar integrity validation is left off for now: a wrong hash would stop the app at launch, so it
 * waits for a build that is opened and tried by hand.
 *
 * It also stops a build that lacks the Node.js JavaScript and TypeScript lessons run in
 * (scripts/fetch-node.mjs): without it those languages would never run in that copy. And it stops
 * a build whose app.asar holds anything but the app's own files, so no working file is shipped.
 */
const { accessSync, constants } = require('node:fs')
const { join } = require('node:path')
const { listPackage } = require('@electron/asar')
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses')

const APP_FILES = ['LICENSE', 'NOTICE', 'node_modules', 'out', 'package.json', 'resources']

/** The top-level names in app.asar (paths like `/out/main/index.js`) that don't belong there. */
function strayFiles(paths) {
  const names = new Set(paths.map((p) => p.split(/[\\/]/).filter(Boolean)[0]))
  return [...names].filter((name) => name && !APP_FILES.includes(name)).sort()
}
exports.strayFiles = strayFiles

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return
  const app = join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
  const node = join(app, 'Contents/Resources/app.asar.unpacked/resources/node/node')
  try {
    accessSync(node, constants.X_OK)
  } catch {
    throw new Error(`${node} is missing or not executable: run \`npm run fetch:node\` first.`)
  }
  const stray = strayFiles(listPackage(join(app, 'Contents/Resources/app.asar')))
  if (stray.length) throw new Error(`app.asar holds files that must not ship: ${stray.join(', ')}.`)
  await flipFuses(app, {
    version: FuseVersion.V1,
    // electron-builder signs the app after this hook; this keeps an unsigned arm64 build runnable.
    resetAdHocDarwinSignature: true,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: true
  })
}
