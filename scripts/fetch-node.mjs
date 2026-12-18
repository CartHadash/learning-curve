/* eslint-disable @typescript-eslint/explicit-function-return-type -- a plain JavaScript build script */
/**
 * Puts the Node.js that runs JavaScript and TypeScript lessons into resources/node (security
 * review 2026-12-18). Electron's own Node.js runs inside the app and can't be wrapped in macOS's
 * sandbox, so the app carries a plain `node` program (MIT) and starts it under sandbox-exec like
 * every other language.
 *
 * The archive comes from nodejs.org for one pinned version and is checked against the SHA-256
 * written below (taken from that release's SHASUMS256.txt): a download that doesn't match stops
 * the build. It is kept in .cache/node (not in git), so later builds don't fetch it again, and
 * only `node` and its LICENSE are taken out of it. electron-builder unpacks resources/** from
 * app.asar, so the packed app has it at Contents/Resources/app.asar.unpacked/resources/node/node,
 * signed with the rest of the app.
 *
 * To move to a newer Node.js: change NODE_VERSION, copy the darwin-arm64 .tar.xz line from
 * https://nodejs.org/dist/v<version>/SHASUMS256.txt into NODE_SHA256, and run it.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** An LTS release (Lithium), released 2026-12-17. */
export const NODE_VERSION = '26.15.1'
export const NODE_SHA256 = '6c0bb15defe2f5ce840456c1fbb47a9e53a5783ae6a6da0014b73bb81f0d2d20'

const NAME = `node-v${NODE_VERSION}-darwin-arm64`
export const NODE_URL = `https://nodejs.org/dist/v${NODE_VERSION}/${NAME}.tar.xz`

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CACHE = join(ROOT, '.cache', 'node')
const OUT = join(ROOT, 'resources', 'node')

export const sha256 = (data) => createHash('sha256').update(data).digest('hex')

/** The archive's bytes, or an error that says what went wrong; nothing unchecked is kept. */
export function checked(data, expected = NODE_SHA256) {
  const got = sha256(data)
  if (got !== expected)
    throw new Error(`${NAME}.tar.xz doesn't match its pinned SHA-256 (got ${got}): not used.`)
  return data
}

async function archive() {
  const file = join(CACHE, `${NAME}.tar.xz`)
  if (existsSync(file)) {
    try {
      checked(readFileSync(file))
      return file
    } catch {
      console.log('The cached Node.js archive is damaged: fetching it again.')
    }
  }
  console.log(`Fetching Node.js ${NODE_VERSION} from nodejs.org…`)
  const res = await fetch(NODE_URL)
  if (!res.ok) throw new Error(`${NODE_URL} answered ${res.status}.`)
  const data = checked(Buffer.from(await res.arrayBuffer()))
  mkdirSync(CACHE, { recursive: true })
  writeFileSync(`${file}.part`, data)
  renameSync(`${file}.part`, file)
  return file
}

async function main() {
  const file = await archive()
  mkdirSync(CACHE, { recursive: true })
  const tmp = mkdtempSync(join(CACHE, 'unpack-'))
  try {
    execFileSync('/usr/bin/tar', ['-xf', file, '-C', tmp, `${NAME}/bin/node`, `${NAME}/LICENSE`])
    rmSync(OUT, { recursive: true, force: true })
    mkdirSync(OUT, { recursive: true })
    copyFileSync(join(tmp, NAME, 'bin', 'node'), join(OUT, 'node'))
    chmodSync(join(OUT, 'node'), 0o755)
    copyFileSync(join(tmp, NAME, 'LICENSE'), join(OUT, 'LICENSE'))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  if (process.platform === 'darwin' && process.arch === 'arm64') {
    const version = execFileSync(join(OUT, 'node'), ['--version'], { encoding: 'utf8' }).trim()
    if (version !== `v${NODE_VERSION}`) throw new Error(`resources/node/node says ${version}.`)
  }
  console.log(`Node.js ${NODE_VERSION} is in resources/node.`)
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
)
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  })
