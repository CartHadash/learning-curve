/**
 * What Settings and the code box show about each language's tools (code languages design
 * 2026-12-15). Plain types, shared by the main process and the window.
 */
import type { KitId } from './languages'

/** What an install is doing: downloading (bytes so far, of a total when known) or unpacking. */
export type InstallStep =
  { step: 'download'; got: number; total: number | null } | { step: 'unpack' }

/**
 * ready: the app's own tools; mac: the Mac's own; missing: none yet; installing: on its way.
 */
export type KitState = 'ready' | 'mac' | 'missing' | 'installing'

export interface KitStatus {
  kit: KitId
  state: KitState
  /** The app has its own copy, which Remove takes away. */
  own: boolean
  /** What an install is doing right now. */
  progress?: InstallStep
  /** Why the last install failed. */
  error?: string
}
