/**
 * The LaunchAgent that starts Learning Curve in its hidden --brief mode at the brief's time, even
 * when the app is closed (launchd runs a missed time when the Mac wakes). Written only when he
 * switches the brief on, and removed when he switches it off.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'

export const BRIEF_LABEL = 'app.learningcurve.brief'
/**
 * A brief job under the app id used before `app.learningcurve` (changed 2026-12-14): any
 * `<prefix>.learningcurve.brief` label, with or without a test copy's 8-character suffix, that is
 * not the current one.
 */
const OLD_LABEL = /^(?!app\.learningcurve\.)[\w.-]+\.learningcurve\.brief(\.[0-9a-f]{8})?$/

/** The job for one data folder: what it runs, and a name of its own when the folder isn't the
 * usual one, so a test copy of the app never replaces his real schedule. */
export function agentFor(o: {
  /** The data folder this app was started with (before any "-dev" suffix). */
  dataDir: string
  defaultDataDir: string
  packaged: boolean
  execPath: string
  appPath: string
}): { label: string; args: string[] } {
  // Only the installed app on its usual folder owns the plain name; the development app and any
  // other folder get one of their own, so they can never replace or remove his real schedule.
  const label =
    o.packaged && o.dataDir === o.defaultDataDir
      ? BRIEF_LABEL
      : `${BRIEF_LABEL}.${createHash('sha256')
          .update(`${o.packaged ? 'app' : 'dev'}:${o.dataDir}`)
          .digest('hex')
          .slice(0, 8)}`
  const app = o.packaged ? [o.execPath] : [o.execPath, o.appPath]
  return { label, args: [...app, `--user-data-dir=${o.dataDir}`, '--brief'] }
}

const xml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function plist(label: string, args: string[], hour: number, minute: number): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${xml(label)}</string>
  <key>ProgramArguments</key>
  <array>
${args.map((a) => `    <string>${xml(a)}</string>`).join('\n')}
  </array>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key>
    <integer>${hour}</integer>
    <key>Minute</key>
    <integer>${minute}</integer>
  </dict>
  <key>RunAtLoad</key>
  <false/>
  <key>StandardOutPath</key>
  <string>/dev/null</string>
  <key>StandardErrorPath</key>
  <string>/dev/null</string>
</dict>
</plist>
`
}

export interface AgentOptions {
  /** Normally ~/Library/LaunchAgents; tests pass a temporary folder. */
  dir: string
  label: string
  args: string[]
  hour: number
  minute: number
  uid: number
  /** Runs launchctl with these arguments. */
  run: (args: string[]) => Promise<void>
  /** Whether launchd has the job loaded now (launchctl print); assumed not when absent. */
  loaded?: () => Promise<boolean>
  /** Waits between a failed load and its retry. */
  wait?: (ms: number) => Promise<void>
}

/** Writes the agent and (re)loads it, so a changed time or app location takes effect. */
export async function install(o: AgentOptions): Promise<void> {
  mkdirSync(o.dir, { recursive: true })
  const file = join(o.dir, `${o.label}.plist`)
  const xml = plist(o.label, o.args, o.hour, o.minute)
  // Already written as wanted and loaded: leave it alone (reloading can interrupt a running brief).
  if (existsSync(file) && readFileSync(file, 'utf8') === xml && (await o.loaded?.())) return
  writeFileSync(file, xml)
  await o.run(['bootout', `gui/${o.uid}/${o.label}`]).catch(() => undefined)
  try {
    await o.run(['bootstrap', `gui/${o.uid}`, file])
  } catch {
    // launchd sometimes refuses a load straight after an unload; one retry is usually enough.
    await (o.wait ?? ((ms: number) => new Promise((r) => setTimeout(r, ms))))(1500)
    await o.run(['bootstrap', `gui/${o.uid}`, file])
  }
}

/** Unloads the agent and removes its file. */
export async function uninstall(
  o: Pick<AgentOptions, 'dir' | 'label' | 'uid' | 'run'>
): Promise<void> {
  await o.run(['bootout', `gui/${o.uid}/${o.label}`]).catch(() => undefined)
  const file = join(o.dir, `${o.label}.plist`)
  if (existsSync(file)) unlinkSync(file)
}

/**
 * Removes brief jobs (ours only) whose data folder no longer exists, such as those of deleted test
 * copies; returns their labels. A job whose folder is still there is never touched.
 */
export async function removeStaleAgents(
  o: Pick<AgentOptions, 'dir' | 'uid' | 'run'>
): Promise<string[]> {
  let names: string[]
  try {
    names = readdirSync(o.dir)
  } catch {
    return []
  }
  const removed: string[] = []
  for (const name of names) {
    if (!name.startsWith(BRIEF_LABEL) || !name.endsWith('.plist')) continue
    const label = name.slice(0, -'.plist'.length)
    let text: string
    try {
      text = readFileSync(join(o.dir, name), 'utf8')
    } catch {
      continue
    }
    const m = /<string>--user-data-dir=([^<]+)<\/string>/.exec(text)
    const folder = m?.[1]
      .replace(/&quot;/g, '"')
      .replace(/&gt;/g, '>')
      .replace(/&lt;/g, '<')
      .replace(/&amp;/g, '&')
    // The real job has no folder named only in old versions; never guess about one without.
    if (!folder || existsSync(folder)) continue
    await uninstall({ dir: o.dir, label, uid: o.uid, run: o.run })
    removed.push(label)
  }
  return removed
}

/**
 * Unloads and removes every brief job still under the old app id's label (the real one and any
 * test copy's), so only one schedule runs; returns their labels. The caller then installs the
 * job under the new label as usual when the brief is on.
 */
export async function removeOldLabelAgents(
  o: Pick<AgentOptions, 'dir' | 'uid' | 'run'>
): Promise<string[]> {
  let names: string[]
  try {
    names = readdirSync(o.dir)
  } catch {
    return []
  }
  const removed: string[] = []
  for (const name of names) {
    if (!name.endsWith('.plist')) continue
    const label = name.slice(0, -'.plist'.length)
    if (!OLD_LABEL.test(label)) continue
    await uninstall({ dir: o.dir, label, uid: o.uid, run: o.run })
    removed.push(label)
  }
  return removed
}
