import { describe, expect, it } from 'vitest'
import {
  SITTING_GAP_MS,
  SITTING_STOPS,
  beat,
  newSitting,
  retime,
  sittingFit,
  sittingLine,
  stopAt,
  stopPlace
} from '../../src/core/study/sitting'

describe('sittings (run 3)', () => {
  it('the slider is uneven: ten minutes to an hour take three quarters of it', () => {
    expect(stopPlace(0)).toBe(0)
    expect(stopPlace(SITTING_STOPS.indexOf(60))).toBe(0.75)
    expect(stopPlace(SITTING_STOPS.length - 1)).toBe(1)
    // Every stop is found again from its own place, and a place between two goes to the nearer.
    SITTING_STOPS.forEach((_, i) => expect(stopAt(stopPlace(i))).toBe(i))
    expect(SITTING_STOPS[stopAt(0.8)]).toBe(75)
    expect(SITTING_STOPS[stopAt(0.24)]).toBe(25)
  })

  it('the clock counts beats, stops at the set time, and starts anew after a long break', () => {
    let s = newSitting(10)
    for (let i = 0; i < 39; i++) s = beat(s, 1000 + i * 15000, 25)
    expect(s).toMatchObject({ usedSeconds: 585, over: false })
    s = beat(s, 600000, 25)
    expect(s).toMatchObject({ usedSeconds: 600, over: true })
    // Keeps going: nothing more is measured.
    expect(beat(s, 615000, 25).usedSeconds).toBe(600)
    // A longer time starts the clock again; half an hour away is a new sitting of the usual time.
    expect(retime(s, 20)).toMatchObject({ minutes: 20, usedSeconds: 600, over: false })
    expect(beat(s, 615000 + SITTING_GAP_MS + 1, 25)).toMatchObject({ minutes: 25, usedSeconds: 15 })
  })

  it('tells the tutor the time, and when it is up', () => {
    expect(sittingLine({ minutes: 25, usedSeconds: 700, over: false })).toContain(
      'about 12 studied'
    )
    expect(sittingLine({ minutes: 25, usedSeconds: 1500, over: true })).toContain('are up')
  })
})

describe('sittingFit', () => {
  it('fits up to the time left plus a quarter, and says where it pauses otherwise', () => {
    expect(sittingFit(undefined, 25)).toBeNull()
    expect(sittingFit(30, 25)).toEqual({ fits: true, need: 30, left: 25 })
    expect(sittingFit(32, 25)).toEqual({ fits: false, need: 32, left: 25 })
    // Time already studied in the sitting comes off what is left.
    expect(sittingFit(30, 25, 10 * 60)).toEqual({ fits: false, need: 30, left: 15 })
  })
})
