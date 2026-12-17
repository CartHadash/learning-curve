import { generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  publicKeyIn,
  signRelease,
  updateMessage as scriptMessage
} from '../../scripts/release/update-signing.mjs'
import { signedByHim, updateMessage } from '../../src/core/update/release'

describe('update signing script', () => {
  it('signs exactly the message the app checks', () => {
    expect(scriptMessage('0.2.2', 'f.dmg', 'ab')).toBe(updateMessage('0.2.2', 'f.dmg', 'ab'))
    const { publicKey, privateKey } = generateKeyPairSync('ed25519')
    const raw = Buffer.from(publicKey.export({ format: 'jwk' }).x as string, 'base64url').toString(
      'base64'
    )
    const sha = 'c'.repeat(64)
    const signature = signRelease(privateKey, '0.2.2', 'Learning-Curve-0.2.2-arm64.dmg', sha)
    expect(
      signedByHim(raw, updateMessage('0.2.2', 'Learning-Curve-0.2.2-arm64.dmg', sha), signature)
    ).toBe(true)
  })

  it('reads the public key out of public-key.ts', () => {
    expect(publicKeyIn("export const UPDATE_PUBLIC_KEY = 'AbC+/9='\n")).toBe('AbC+/9=')
    expect(publicKeyIn("export const UPDATE_PUBLIC_KEY = ''\n")).toBe('')
  })
})
