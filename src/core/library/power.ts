/**
 * When the library indexer should rest. Reading a whole folder costs about 100 s of CPU on the
 * efficiency cores (measured on his CS folder, 2026-11-18), so it reads on battery too, and pauses
 * only when the battery is nearly flat, Low Power Mode is on, or the Mac is running hot.
 */

export type PauseReason = 'battery' | 'low-power' | 'heat'

/** Below this charge (on battery) the indexer waits. His choice, 2026-11-18. */
export const LOW_BATTERY_PERCENT = 10

export interface PowerState {
  onBattery: boolean
  /** Charge in percent, or null on a Mac without a battery. */
  percent: number | null
  lowPowerMode: boolean
  /** Electron's thermal state: nominal, fair, serious or critical. */
  thermal: string
}

/** `pmset -g batt` → power source and charge. */
export function parseBattery(stdout: string): { onBattery: boolean; percent: number | null } {
  const percent = /(\d{1,3})%/.exec(stdout)
  return {
    onBattery: /drawing from 'Battery Power'/.test(stdout),
    percent: percent ? Number(percent[1]) : null
  }
}

/** `pmset -g` → whether Low Power Mode is on. */
export function parseLowPowerMode(stdout: string): boolean {
  return /lowpowermode\s+1/.test(stdout)
}

export function pauseReason(s: PowerState): PauseReason | null {
  if (s.thermal === 'serious' || s.thermal === 'critical') return 'heat'
  if (s.lowPowerMode) return 'low-power'
  if (s.onBattery && s.percent !== null && s.percent < LOW_BATTERY_PERCENT) return 'battery'
  return null
}
