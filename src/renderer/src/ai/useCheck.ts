import { useCallback, useState } from 'react'

/**
 * "Check again" with something to show for it: busy while it asks, then `checked` until the state
 * changes some other way, so a check that finds nothing new still says so.
 */
export function useCheck(ask: () => Promise<boolean>): {
  checking: boolean
  checked: boolean
  check: () => void
  clear: () => void
} {
  const [checking, setChecking] = useState(false)
  const [checked, setChecked] = useState(false)
  const check = (): void => {
    setChecking(true)
    setChecked(false)
    void ask()
      .then((answered) => setChecked(answered))
      .finally(() => setChecking(false))
  }
  const clear = useCallback(() => setChecked(false), [])
  return { checking, checked, check, clear }
}
