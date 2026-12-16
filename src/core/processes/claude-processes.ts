/**
 * Records of the Claude Code processes the app starts, and which of them an earlier run left
 * behind. A leftover keeps answering (and spending his usage) for an app that is gone, so on the
 * next launch it is stopped. Pure logic: the main process reads the system and sends the signals.
 */
import { z } from 'zod'
import { tEn, type TFunction } from '../../shared/i18n'

export type JobKind =
  | 'lesson'
  | 'side'
  | 'demo'
  | 'graph'
  | 'paper-import'
  | 'paper-write'
  | 'paper-mark'
  | 'file-label'
  | 'file-read'
  | 'compact'
  | 'sheet'
  | 'tidy'
  | 'name'
  | 'cue'
  | 'setup'
  | 'subject-draft'

/** What a Claude run is doing, in words for the sidebar and the launch notice. */
export interface Job {
  kind: JobKind
  /** A lower-case phrase: "writing a paper", "the lesson “Planes”". */
  label: string
  /** The lesson it belongs to, for lesson and practice turns. */
  sessionId?: string
}

export interface ProcessEntry {
  id: string
  pid: number
  /** The process group; Claude is its leader, so this equals pid. */
  pgid: number
  /** As `ps` prints it ("lstart"), or null until it has been read. */
  startedAt: string | null
  /** The program that was started. */
  command: string
  /** The app process that started it. */
  appPid: number
  job: Job
}

/** A live process as `ps` reports it. */
export interface Observed {
  pid: number
  startedAt: string
  command: string
}

const JobSchema = z.object({
  kind: z.enum([
    'lesson',
    'side',
    'demo',
    'graph',
    'paper-import',
    'paper-write',
    'paper-mark',
    'file-label',
    'file-read',
    'compact',
    'sheet',
    'tidy',
    'name',
    'cue',
    'setup',
    'subject-draft'
  ]),
  label: z.string(),
  sessionId: z.string().optional()
})

const EntrySchema = z.object({
  id: z.string(),
  pid: z.number().int().positive(),
  pgid: z.number().int().positive(),
  startedAt: z.string().nullable(),
  command: z.string().min(1),
  appPid: z.number().int().positive(),
  job: JobSchema
})

/**
 * The same process as recorded, not just the same number: process ids are reused, so the start
 * time and program must match too. Without a recorded start time it can't be proven, so no.
 */
export function isSameProcess(e: ProcessEntry, o: Observed | undefined): boolean {
  if (!o || e.startedAt === null) return false
  return o.pid === e.pid && o.startedAt === e.startedAt && o.command.includes(e.command)
}

/** Entries an earlier run left still running, whose app is gone. */
export function leftovers(
  entries: ProcessEntry[],
  observed: Map<number, Observed>,
  appAlive: (pid: number) => boolean
): ProcessEntry[] {
  return entries.filter((e) => isSameProcess(e, observed.get(e.pid)) && !appAlive(e.appPid))
}

/**
 * The one line shown on home after leftovers were stopped; null when there were none. The main
 * process passes its own `t` and locale, so the line and its "a, b and c" follow his language.
 */
export function leftoverNotice(jobs: Job[], t: TFunction = tEn, locale = 'en-GB'): string | null {
  if (!jobs.length) return null
  const list = new Intl.ListFormat(locale, { type: 'conjunction' }).format(jobs.map((j) => j.label))
  return t('main.data.processes.leftovers', { jobs: list })
}

/** The record file's contents; anything missing or malformed reads as no entries. */
export function parseEntries(text: string | null): ProcessEntry[] {
  if (!text) return []
  try {
    const r = z.array(EntrySchema).safeParse(JSON.parse(text))
    return r.success ? r.data : []
  } catch {
    return []
  }
}
