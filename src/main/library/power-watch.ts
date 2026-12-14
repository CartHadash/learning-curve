/**
 * The Mac's power state for the library indexer, from Electron (power source, heat) and `pmset`
 * (charge, Low Power Mode). pmset is asked at most once a minute, and only while on battery.
 */
import { execFile } from 'node:child_process'
import {
  parseBattery,
  parseLowPowerMode,
  pauseReason,
  type PauseReason
} from '../../core/library/power'

const pmset = (args: string[]): Promise<string> =>
  new Promise((resolve) =>
    execFile('/usr/bin/pmset', args, { timeout: 3_000, encoding: 'utf8' }, (err, out) =>
      resolve(err ? '' : out)
    )
  )

export class PowerWatch {
  private cached: { at: number; percent: number | null; lowPowerMode: boolean } | null = null

  constructor(
    private readonly electron: { onBattery(): boolean; thermal(): string },
    private readonly maxAgeMs = 60_000
  ) {}

  async paused(): Promise<PauseReason | null> {
    const onBattery = this.electron.onBattery()
    const thermal = this.electron.thermal()
    if (!onBattery) return pauseReason({ onBattery, percent: null, lowPowerMode: false, thermal })
    if (!this.cached || Date.now() - this.cached.at > this.maxAgeMs) {
      const [batt, settings] = await Promise.all([pmset(['-g', 'batt']), pmset(['-g'])])
      this.cached = {
        at: Date.now(),
        percent: parseBattery(batt).percent,
        lowPowerMode: parseLowPowerMode(settings)
      }
    }
    return pauseReason({ onBattery, thermal, ...this.cached })
  }
}
