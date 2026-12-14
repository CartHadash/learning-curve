import { describe, expect, it } from 'vitest'
// @ts-expect-error: a plain .mjs build script, without type declarations
import { hasInkAtCentre } from '../../scripts/icon/pixels.mjs'

/** A BGRA bitmap, as Electron's NativeImage.toBitmap() gives, all one colour. */
const bitmap = (size: number, alpha: number): Buffer =>
  Buffer.alloc(size * size * 4, 0).map((_, i) => (i % 4 === 3 ? alpha : 0x4a)) as Buffer

describe('hasInkAtCentre', () => {
  it('catches a capture taken before the hidden window painted (all transparent)', () => {
    expect(hasInkAtCentre(bitmap(16, 0), 16, 16)).toBe(false)
  })

  it('accepts a drawn icon, whose centre is the solid blue-violet body', () => {
    expect(hasInkAtCentre(bitmap(16, 255), 16, 16)).toBe(true)
  })
})
