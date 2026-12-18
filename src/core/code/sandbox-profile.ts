/**
 * The walls around code he runs (security review 2026-12-17). Every program a code check starts
 * runs under macOS's `sandbox-exec` with this profile: no network at all, writes only into the
 * run's own folders, and the private parts of his Mac unreadable. Reading stays allowed elsewhere,
 * because Python, compilers and Java can live anywhere under his home (pyenv, conda, rustup).
 *
 * In this language (SBPL) the last rule that matches wins, so each `allow` that makes an exception
 * comes after the `deny` it narrows (checked by hand with sandbox-exec, 2026-12-17). Rules match
 * real paths, never symlinks: every path given here must already be resolved (/private/var, not
 * /var).
 */

export interface SandboxPaths {
  /** His home folder, resolved. */
  home: string
  /** The only folders a run may write into: its own folder, and any cache its tools keep. */
  writable: string[]
  /** The app's own data folder (userData), resolved: unreadable except for `readable`. */
  appData?: string
  /** Folders inside the app's data that runs need to read (the kits, the app's own Python). */
  readable?: string[]
}

/** Folders under his home that a run never reads: keys, sign-ins, mail, browsers, his files. */
export const PRIVATE_HOME = [
  '.ssh',
  '.aws',
  '.gnupg',
  '.codex',
  '.claude',
  '.config',
  '.docker',
  '.kube',
  '.netrc',
  '.npmrc',
  '.pypirc',
  '.git-credentials',
  '.zsh_history',
  '.bash_history',
  'Documents',
  'Desktop',
  'Downloads',
  'Library/Keychains',
  'Library/Mail',
  'Library/Messages',
  'Library/Cookies',
  'Library/Safari',
  'Library/Containers',
  'Library/Group Containers',
  'Library/Application Support/Google',
  'Library/Application Support/Firefox',
  'Library/Application Support/BraveSoftware',
  'Library/Application Support/Arc',
  'Library/Application Support/Microsoft Edge',
  'Library/Application Support/Chromium'
]

/** Every copy of the app's data (Learning Curve, Learning Curve Dev, …) starts with this. */
const APP_DATA_PREFIX = 'Library/Application Support/Learning Curve'

/**
 * A path as an SBPL string literal. Backslashes and double quotes are escaped; a path with a
 * control character (a newline, say) is refused, so a strange folder name can never end the
 * string early and add a rule of its own.
 */
export function sbplString(path: string): string {
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(path)) throw new Error(`Unsafe path for the sandbox: ${path}`)
  if (!path.startsWith('/')) throw new Error(`The sandbox needs an absolute path: ${path}`)
  return `"${path.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

const trimEnd = (p: string): string => (p.length > 1 ? p.replace(/\/+$/, '') : p)

/** The profile, as text for `sandbox-exec -p`. */
/** Every folder above these paths, from the root down, once each. */
function ancestorsOf(paths: string[]): string[] {
  const out = new Set<string>()
  for (const path of paths) {
    const parts = trimEnd(path).split('/').filter(Boolean)
    for (let i = 1; i < parts.length; i++) out.add(`/${parts.slice(0, i).join('/')}`)
  }
  return [...out]
}

export function sandboxProfile(p: SandboxPaths): string {
  const home = trimEnd(p.home)
  const under = (rel: string): string => sbplString(`${home}/${rel}`)
  const lines = [
    '(version 1)',
    '(allow default)',
    // No network: not the internet, not this Mac's own servers, not even name lookups.
    '(deny network*)',
    // Local sockets inside the run's own folders only (build tools talk to their helpers so).
    ...p.writable.map(
      (w) =>
        `(allow network* (local unix-socket (subpath ${sbplString(trimEnd(w))})) (remote unix-socket (subpath ${sbplString(trimEnd(w))})))`
    ),
    // No opening apps or web pages, and no scripting other apps: both would reach past the walls.
    '(deny appleevent-send)',
    // No camera or microphone: a run could otherwise use a permission given to the app.
    '(deny device-camera)',
    '(deny device-microphone)',
    // (LaunchServices answers on com.apple.coreservices.* and com.apple.lsd.*: blocking only
    // launchservicesd still let `open -a` start an app; checked by hand, 2026-12-17.)
    '(deny mach-lookup (global-name-regex #"^com\\.apple\\.coreservices\\.") (global-name-regex #"^com\\.apple\\.lsd\\."))',
    // Reading: everything except his private folders and the app's own data.
    `(deny file-read* ${PRIVATE_HOME.map((rel) => `(subpath ${under(rel)})`).join(' ')})`,
    `(deny file-read* (prefix ${under(APP_DATA_PREFIX)})${p.appData ? ` (subpath ${sbplString(trimEnd(p.appData))})` : ''})`,
    ...(p.readable?.length
      ? [
          `(allow file-read* ${p.readable.map((r) => `(subpath ${sbplString(trimEnd(r))})`).join(' ')})`,
          // The folders above a readable one may be looked at (not listed or read): Java and .NET
          // work out their own full path through them, and crashed without it (2026-12-17).
          `(allow file-read-metadata ${ancestorsOf(p.readable)
            .map((d) => `(literal ${sbplString(d)})`)
            .join(' ')})`
        ]
      : []),
    // Writing: only the run's own folders, and the harmless devices.
    '(deny file-write*)',
    `(allow file-write* ${[
      ...p.writable.map((w) => `(subpath ${sbplString(trimEnd(w))})`),
      '(literal "/dev/null")',
      '(literal "/dev/zero")',
      '(literal "/dev/dtracehelper")',
      '(literal "/dev/tty")',
      '(subpath "/dev/fd")'
    ].join(' ')})`
  ]
  return `${lines.join('\n')}\n`
}
