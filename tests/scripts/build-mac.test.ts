import { describe, expect, it } from 'vitest'
// @ts-expect-error: a plain .mjs build script, without type declarations
import { LOCAL_IDENTITY, builderArgs, pickIdentity } from '../../scripts/build-mac.mjs'

describe('pickIdentity', () => {
  it('signs with his local certificate once macOS trusts it for code signing', () => {
    const out = `  1) 3F2A9C "${LOCAL_IDENTITY}"
     1 valid identities found`
    expect(pickIdentity(out)).toBe('Learning Curve Local')
  })

  it('does not use the certificate while it is untrusted (electron-builder would skip signing)', () => {
    const out = `  1) 3F2A9C "${LOCAL_IDENTITY}" (CSSMERR_TP_NOT_TRUSTED)
     1 identities found`
    expect(pickIdentity(out)).toBeNull()
  })

  it('makes a failed signing stop the build instead of passing quietly', () => {
    expect(builderArgs(LOCAL_IDENTITY)).toEqual([
      'electron-builder',
      '--mac',
      '-c.mac.identity=Learning Curve Local',
      '-c.forceCodeSigning=true'
    ])
    expect(builderArgs(null)).toEqual(['electron-builder', '--mac'])
  })

  it('falls back to ad-hoc (null) on a Mac without it', () => {
    const out = `Policy: Code Signing
  Matching identities
     0 identities found`
    expect(pickIdentity(out)).toBeNull()
  })
})
