import { describe, expect, it } from 'vitest'
import { parseBattery, parseLowPowerMode, pauseReason } from '../../src/core/library/power'

describe('reading the Mac power state from pmset', () => {
  it('reads the power source and the charge', () => {
    expect(
      parseBattery(
        "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=21954659)\t87%; discharging; 8:52 remaining present: true"
      )
    ).toEqual({ onBattery: true, percent: 87 })
    expect(
      parseBattery(
        "Now drawing from 'AC Power'\n -InternalBattery-0 (id=1)\t100%; charged; 0:00 remaining present: true"
      )
    ).toEqual({ onBattery: false, percent: 100 })
    expect(parseBattery("Now drawing from 'AC Power'")).toEqual({ onBattery: false, percent: null })
  })

  it('reads whether Low Power Mode is on', () => {
    expect(parseLowPowerMode(' lowpowermode         1\n sleep 1')).toBe(true)
    expect(parseLowPowerMode(' lowpowermode         0')).toBe(false)
    expect(parseLowPowerMode('')).toBe(false)
  })
})

describe('pauseReason', () => {
  const ok = { onBattery: true, percent: 50, lowPowerMode: false, thermal: 'nominal' }
  it('reads on battery, and pauses only when the battery is low, Low Power Mode is on, or it is hot', () => {
    expect(pauseReason(ok)).toBeNull()
    expect(pauseReason({ ...ok, percent: 10 })).toBeNull()
    expect(pauseReason({ ...ok, percent: 9 })).toBe('battery')
    expect(pauseReason({ ...ok, onBattery: false, percent: 5 })).toBeNull() // charging
    expect(pauseReason({ ...ok, lowPowerMode: true })).toBe('low-power')
    expect(pauseReason({ ...ok, thermal: 'serious' })).toBe('heat')
    expect(pauseReason({ ...ok, onBattery: false, thermal: 'critical' })).toBe('heat')
  })
})
