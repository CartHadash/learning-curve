import { describe, expect, it } from 'vitest'
import { readAppearance, writeAppearance } from '../../../src/main/home/home-ipc'

/** A settings store that is just a map. */
function store(): {
  get: (k: string) => string | null
  set: (k: string, v: string | null) => void
} {
  const m = new Map<string, string>()
  return {
    get: (k) => m.get(k) ?? null,
    set: (k, v) => void (v === null ? m.delete(k) : m.set(k, v))
  }
}

describe('appearance sounds', () => {
  it('sounds default on at volume 30', () => {
    const a = readAppearance(store() as never)
    expect(a.sounds).toBe(true)
    expect(a.soundVolume).toBe(30)
  })

  it("setting sounds off persists 'off', and on clears it", () => {
    const s = store()
    expect(writeAppearance(s as never, { sounds: false }).sounds).toBe(false)
    expect(s.get('sounds')).toBe('off')
    expect(writeAppearance(s as never, { sounds: true }).sounds).toBe(true)
    expect(s.get('sounds')).toBeNull()
  })

  it('volume clamps 0..100 and rounds', () => {
    const s = store()
    expect(writeAppearance(s as never, { soundVolume: 55.6 }).soundVolume).toBe(56)
    expect(writeAppearance(s as never, { soundVolume: 400 }).soundVolume).toBe(100)
    expect(writeAppearance(s as never, { soundVolume: -3 }).soundVolume).toBe(0)
    expect(writeAppearance(s as never, { soundVolume: Number.NaN }).soundVolume).toBe(0)
  })

  it('a damaged stored volume reads as the default', () => {
    const s = store()
    s.set('sound_volume', 'loud')
    expect(readAppearance(s as never).soundVolume).toBe(30)
  })
})
