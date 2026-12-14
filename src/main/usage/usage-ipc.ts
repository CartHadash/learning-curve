/**
 * The usage report's main side (first-run setup design §7): recording setup steps and feature
 * counts without ever getting in the way, building the report from the database, and saving it
 * where the person chooses.
 */
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { BrowserWindow, dialog, ipcMain } from 'electron'
import { buildUsageReport, type UsageReport } from '../../core/usage/report'
import type { FeatureName, SetupEventName } from '../../core/usage/events'
import type { ProgrammeKind } from '../../core/profile/profile'
import type { Language } from '../../shared/i18n'
import { localDate } from '../../core/common/dates'
import type { UsageRepo } from '../db/usage-repo'

export interface UsageRecorder {
  /** Counts a feature once; a failure is logged, never thrown. */
  count: (feature: FeatureName) => void
  /** Records a setup step now; a failure is logged, never thrown. */
  event: (name: SetupEventName) => void
  /** Whether this step was recorded before (in the 180 days kept). */
  has: (name: SetupEventName) => boolean
}

/** Recording is a side note: a full disk or a locked database must never stop what he did. */
export function usageRecorder(repo: Pick<UsageRepo, 'count' | 'event' | 'events'>): UsageRecorder {
  const quietly = (what: string, fn: () => void): void => {
    try {
      fn()
    } catch (e) {
      console.error(`[usage] could not record ${what}`, e instanceof Error ? e.message : e)
    }
  }
  return {
    count: (feature) => quietly(feature, () => repo.count(feature)),
    event: (name) => quietly(name, () => repo.event(name)),
    has: (name) => {
      try {
        return repo.events().some((e) => e.name === name)
      } catch {
        return false
      }
    }
  }
}

export interface UsageReportDeps {
  usage: Pick<UsageRepo, 'calls' | 'events' | 'counters'>
  appVersion: () => string
  /** The macOS version, e.g. "26.1". */
  macos: () => string
  language: () => Language
  programmeKind: () => ProgrammeKind | null
  /** How many subjects he has (removed ones left out). */
  subjectCount: () => number
  now: () => Date
}

export function usageReport(deps: UsageReportDeps): UsageReport {
  return buildUsageReport({
    appVersion: deps.appVersion(),
    macos: deps.macos(),
    language: deps.language(),
    programmeKind: deps.programmeKind(),
    subjectCount: deps.subjectCount(),
    calls: deps.usage.calls(),
    events: deps.usage.events(),
    counters: deps.usage.counters(),
    now: deps.now()
  })
}

/** The file's suggested name, dated in his time zone. */
export const reportFileName = (now: Date): string => `learning-curve-usage-${localDate(now)}.json`

export function registerUsageHandlers(deps: UsageReportDeps & { documents: string }): void {
  ipcMain.handle('usage:report', () => usageReport(deps))
  // The file holds exactly what the page shows: the report is built again here, never taken
  // from the window.
  ipcMain.handle('usage:save', async (e) => {
    const report = usageReport(deps)
    const opts = {
      defaultPath: join(deps.documents, reportFileName(deps.now())),
      filters: [{ name: 'JSON', extensions: ['json'] }]
    }
    const owner = BrowserWindow.fromWebContents(e.sender)
    const r = owner ? await dialog.showSaveDialog(owner, opts) : await dialog.showSaveDialog(opts)
    if (r.canceled || !r.filePath) return null
    await writeFile(r.filePath, JSON.stringify(report, null, 2))
    return r.filePath
  })
}
