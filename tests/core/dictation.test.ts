import { describe, expect, it } from 'vitest'
import {
  NOTHING_HEARD,
  hear,
  localeFor,
  loudness,
  parseLine,
  toPcm16,
  withHeard
} from '../../src/core/dictation/words'

describe('dictation', () => {
  it('listens in the app language unless he picked one', () => {
    expect(localeFor('app', 'ru')).toBe('ru-RU')
    expect(localeFor('app', 'en')).toBe('en-US')
    expect(localeFor('en', 'ru')).toBe('en-US')
  })

  it('joins settled and moving words to what he had typed', () => {
    let h = hear(NOTHING_HEARD, { type: 'partial', text: 'the deriv' })
    expect(withHeard('So', h)).toBe('So the deriv')
    h = hear(h, { type: 'final', text: 'the derivative ' })
    h = hear(h, { type: 'partial', text: 'is cos' })
    expect(withHeard('So', h)).toBe('So the derivative is cos')
    expect(withHeard('', h)).toBe('the derivative is cos')
    expect(withHeard('So\n', hear(h, { type: 'end' }))).toBe('So\nthe derivative is cos')
  })

  it('reads only the lines it knows from the helper', () => {
    expect(parseLine('{"type":"final","text":"hi"}')).toEqual({ type: 'final', text: 'hi' })
    expect(parseLine('{"type":"error","code":"no_model"}')).toEqual({
      type: 'error',
      code: 'no_model'
    })
    expect(parseLine('{"type":"error","code":"rm -rf"}')).toEqual({ type: 'error', code: 'failed' })
    expect(parseLine('{"type":"partial"}')).toBeNull()
    expect(parseLine('not json')).toBeNull()
  })

  it('packs sound as 16-bit samples and hears silence as nothing', () => {
    expect([...toPcm16(new Float32Array([0, 1, -1, 2]))]).toEqual([0, 32767, -32767, 32767])
    expect(loudness(new Float32Array(1600))).toBe(0)
    expect(loudness(new Float32Array(1600).fill(0.1))).toBeGreaterThan(0.5)
  })
})
