/**
 * Background mode, for development and testing only: the app runs with its window hidden, no Dock
 * icon and without taking focus, so checks can drive it (over the debugging port) while he keeps
 * working. Started with --background; the installed app ignores the flag.
 */
export function runsInBackground(argv: readonly string[], packaged: boolean): boolean {
  return !packaged && argv.includes('--background')
}

/**
 * Whether a run should set its Dock icon to the app's own (app icon design 2026-12-03): only a
 * development run on the Mac, which otherwise shows Electron's stock icon. The installed app has
 * its icon in its bundle, and a hidden background check has no Dock icon at all.
 */
export function showsDevDockIcon(
  platform: string,
  packaged: boolean,
  background: boolean
): boolean {
  return platform === 'darwin' && !packaged && !background
}
