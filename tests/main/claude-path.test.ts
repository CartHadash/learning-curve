import { describe, expect, it } from 'vitest'
import { unpackedPath } from '../../src/main/engine/claude-path'

describe('claude path', () => {
  it('points inside the packed archive at its unpacked copy', () => {
    expect(
      unpackedPath(
        '/Applications/Learning Curve.app/Contents/Resources/app.asar/node_modules/x/claude'
      )
    ).toBe(
      '/Applications/Learning Curve.app/Contents/Resources/app.asar.unpacked/node_modules/x/claude'
    )
    expect(unpackedPath('/dev/node_modules/x/claude')).toBe('/dev/node_modules/x/claude')
  })
})
