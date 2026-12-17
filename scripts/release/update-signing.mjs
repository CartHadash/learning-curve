/* eslint-disable @typescript-eslint/explicit-function-return-type -- a plain JavaScript release script */
/**
 * Signing releases for in-app updates (docs/plans/2026-12-17-updater.md). The private key lives
 * only in the developer's Keychain and is never printed; the app holds the public half in
 * src/core/update/public-key.ts.
 *
 *   npm run update-key                   once: make the key pair (refuses to replace one)
 *   npm run sign-update -- <path to dmg>  each release: write <dmg>.sig next to the dmg
 */
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  verify
} from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { createReadStream, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const SERVICE = 'Learning Curve update key'
const ACCOUNT = 'learning-curve'
const KEY_FILE = join(ROOT, 'src', 'core', 'update', 'public-key.ts')

/** Must match updateMessage in src/core/update/release.ts (a test checks they agree). */
export const updateMessage = (version, file, sha256) =>
  `learning-curve-update\n${version}\n${file}\n${sha256}\n`

export async function sha256Of(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

/** The base64 signature of this release file, with the private key as a KeyObject. */
export function signRelease(privateKey, version, file, sha256) {
  return sign(null, Buffer.from(updateMessage(version, file, sha256)), privateKey).toString(
    'base64'
  )
}

/** The raw public key (base64) written into public-key.ts, or '' when none is set yet. */
export function publicKeyIn(source) {
  return /UPDATE_PUBLIC_KEY = '([A-Za-z0-9+/=]*)'/.exec(source)?.[1] ?? ''
}

const rawPublic = (publicKey) =>
  Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64')

function keychainHasKey(service) {
  return spawnSync('security', ['find-generic-password', '-s', service, '-a', ACCOUNT]).status === 0
}

/**
 * Stores the key through `security -i`, so it never appears in a process list. `-T ""` trusts no
 * program, so every read (each signing) asks him in a Keychain dialog: a script running as him
 * can't take the key quietly.
 */
function storeKey(service, der) {
  const r = spawnSync('security', ['-i'], {
    input: `add-generic-password -s "${service}" -a ${ACCOUNT} -T "" -w ${der}\n`,
    encoding: 'utf8'
  })
  if (r.status !== 0 || !keychainHasKey(service)) throw new Error('The Keychain refused the key.')
}

function readKey(service) {
  const r = spawnSync('security', ['find-generic-password', '-s', service, '-a', ACCOUNT, '-w'], {
    encoding: 'utf8'
  })
  if (r.status !== 0)
    throw new Error(`No "${service}" in the Keychain: run npm run update-key first.`)
  return createPrivateKey({
    key: Buffer.from(r.stdout.trim(), 'base64'),
    format: 'der',
    type: 'pkcs8'
  })
}

export function makeKey(service = SERVICE, keyFile = KEY_FILE) {
  const source = readFileSync(keyFile, 'utf8')
  if (keychainHasKey(service) || publicKeyIn(source))
    throw new Error(
      'An update key already exists. Replacing it would stop every installed copy from updating, so this refuses.'
    )
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  storeKey(service, privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'))
  const raw = rawPublic(publicKey)
  writeFileSync(
    keyFile,
    source.replace(/UPDATE_PUBLIC_KEY = '[^']*'/, `UPDATE_PUBLIC_KEY = '${raw}'`)
  )
  return raw
}

export async function signDmg(dmg, version, service = SERVICE, keyFile = KEY_FILE) {
  const file = basename(dmg)
  if (!file.startsWith(`Learning-Curve-${version}-`) || !file.endsWith('.dmg'))
    throw new Error(`Expected Learning-Curve-${version}-<chip>.dmg, got ${file}.`)
  const privateKey = readKey(service)
  const sha256 = await sha256Of(dmg)
  const signature = signRelease(privateKey, version, file, sha256)
  // The key in the app must be this key's other half, or every update would be refused.
  const raw = publicKeyIn(readFileSync(keyFile, 'utf8'))
  const theirs =
    raw &&
    createPublicKey({
      key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(raw, 'base64').toString('base64url') },
      format: 'jwk'
    })
  if (
    !theirs ||
    !verify(
      null,
      Buffer.from(updateMessage(version, file, sha256)),
      theirs,
      Buffer.from(signature, 'base64')
    )
  )
    throw new Error(
      'The public key in src/core/update/public-key.ts does not match the Keychain key.'
    )
  writeFileSync(`${dmg}.sig`, `${signature}\n`)
  return `${dmg}.sig`
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [command, dmg] = process.argv.slice(2)
  try {
    if (command === 'make-key') {
      makeKey()
      console.log(
        'Made the update key: the private half is in your Keychain, the public half in src/core/update/public-key.ts. Commit that file.'
      )
    } else if (command === 'sign' && dmg) {
      // --version X signs a test build of another version; a release signs package.json's.
      const flag = process.argv.indexOf('--version')
      const version =
        flag > 0
          ? process.argv[flag + 1]
          : JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version
      console.log(`Signed: ${await signDmg(dmg, version)}. Upload it to the release with the dmg.`)
    } else {
      console.error('Use: npm run update-key, or npm run sign-update -- <path to dmg>')
      process.exit(1)
    }
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e))
    process.exit(1)
  }
}
