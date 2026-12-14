import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { Session } from '../../../core/types'
import { clean } from '../subjects/errors'

/**
 * Shows setup's conversation in place of the app (`App` provides it): Run setup again hands it
 * the new conversation once the main process has started it.
 */
export const RunSetupContext = createContext<(session: Session) => void>(() => undefined)

/**
 * Run setup again (first-run setup design 2026-12-04, §1): a new setup conversation that starts
 * from his profile and asks what has changed. The click is his, so its first turn starts.
 */
export function useRunSetupAgain(): { run: () => void; busy: boolean; error: string | null } {
  const open = useContext(RunSetupContext)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Opening the conversation swaps the app (and this screen) away.
  const live = useRef(true)
  useEffect(
    () => () => {
      live.current = false
    },
    []
  )
  const run = (): void => {
    if (busy) return
    setBusy(true)
    setError(null)
    void window.lc
      .invoke('setup:rerun', undefined)
      .then(open, (e: unknown) => live.current && setError(clean(e)))
      .finally(() => live.current && setBusy(false))
  }
  return { run, busy, error }
}
