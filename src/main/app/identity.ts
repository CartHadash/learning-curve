/**
 * Who this build is (first-run setup design §8). Normally it is his Learning Curve. The Trial is a
 * second app with its own name (so its own data folder), window title and Claude login folder, so
 * he can try the first-run setup as a brand-new user without touching his own data or login.
 */
export interface AppIdentity {
  name: 'Learning Curve' | 'Learning Curve Trial'
  title: string
  /** Where the Trial's own Claude login lives; null means Claude's usual place (his login). */
  claudeConfigDir: string | null
  /** The Trial: its window keeps its own title, and every page shows a small Trial mark. */
  trial: boolean
}

/** `userData` turns an app name into its data folder (Electron's `app.getPath('userData')` once named). */
export function appIdentity(trial: boolean, userData: (name: string) => string): AppIdentity {
  if (!trial)
    return { name: 'Learning Curve', title: 'Learning Curve', claudeConfigDir: null, trial: false }
  const name = 'Learning Curve Trial'
  return { name, title: name, claudeConfigDir: `${userData(name)}/claude`, trial: true }
}
