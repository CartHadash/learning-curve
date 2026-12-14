/* eslint-disable @typescript-eslint/explicit-function-return-type -- a plain JavaScript build script */
/**
 * Packages the macOS app (small fixes design 2026-12-03 §1). An ad-hoc signature changes with
 * every build, so the Keychain treats each build as a new app and asks for the password again.
 * When the Mac has a code-signing certificate named "Learning Curve Local" (made once in
 * Keychain Access), the build is signed with it instead: the app's identity then stays the same
 * across builds and "Always Allow" sticks. Without it (anyone else's Mac) it stays ad-hoc.
 */
import { execFileSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const LOCAL_IDENTITY = 'Learning Curve Local'

/**
 * The identity to sign with, from `security find-identity -v -p codesigning`, or null for ad-hoc.
 * electron-builder only signs with an identity macOS trusts; an untrusted one would make it skip
 * signing without failing, so an untrusted certificate counts as none.
 */
export function pickIdentity(findIdentityOutput) {
  const line = findIdentityOutput.split('\n').find((l) => l.includes(`"${LOCAL_IDENTITY}"`))
  return line && !line.includes('CSSMERR') ? LOCAL_IDENTITY : null
}

/** electron-builder's arguments. With his certificate, a failed signing stops the build. */
export function builderArgs(identity, { trial = false } = {}) {
  const args = ['electron-builder', '--mac']
  if (identity) args.push(`-c.mac.identity=${identity}`, '-c.forceCodeSigning=true')
  // The Trial (first-run setup design §8): another app id and name, built into its own folder.
  if (trial)
    args.push(
      '-c.appId=app.learningcurve.trial',
      '-c.productName=Learning Curve Trial',
      '-c.directories.output=dist-trial'
    )
  return args
}

function findIdentities(validOnly) {
  try {
    return execFileSync(
      '/usr/bin/security',
      ['find-identity', ...(validOnly ? ['-v'] : []), '-p', 'codesigning'],
      { encoding: 'utf8' }
    )
  } catch {
    return '' // no `security` tool or no keychain: sign ad-hoc
  }
}

function main() {
  const identity = pickIdentity(findIdentities(true))
  if (identity) console.log(`Signing with the "${identity}" certificate.`)
  else if (findIdentities(false).includes(`"${LOCAL_IDENTITY}"`))
    console.log(
      `The "${LOCAL_IDENTITY}" certificate is there but not trusted yet, so this build is signed ad-hoc.\n` +
        'In Keychain Access, double-click it, open Trust and set Code Signing to Always Trust.'
    )
  else
    console.log(
      `No "${LOCAL_IDENTITY}" certificate: signing ad-hoc (the Keychain will ask again after each build).`
    )
  const trial = process.argv.includes('--trial')
  execFileSync('npx', builderArgs(identity, { trial }), { stdio: 'inherit' })
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
)
  main()
