import { describe, expect, it } from 'vitest'
// @ts-expect-error: a plain .mjs build script, without type declarations
import { NODE_SHA256, NODE_URL, NODE_VERSION, checked, sha256 } from '../../scripts/fetch-node.mjs'

describe('the Node.js the app carries', () => {
  it('is one pinned release from nodejs.org, with its SHA-256', () => {
    expect(NODE_URL).toBe(
      `https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-darwin-arm64.tar.xz`
    )
    expect(NODE_SHA256).toMatch(/^[0-9a-f]{64}$/)
  })

  it('uses a download only when it matches the pinned hash', () => {
    const data = Buffer.from('an archive')
    expect(checked(data, sha256(data))).toBe(data)
    expect(() => checked(Buffer.from('something else'), sha256(data))).toThrow(/SHA-256/)
    expect(() => checked(data)).toThrow(/doesn't match/)
  })
})
