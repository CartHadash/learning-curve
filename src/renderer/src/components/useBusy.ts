import { useCallback, useRef, useState } from 'react'

/**
 * For a button that starts something that costs (writing a paper, confirming marks): while one run
 * is in flight, further presses do nothing, and `busy` disables the button. The ref catches a
 * second click that lands before React has re-rendered.
 */
export function useBusy(): [busy: boolean, run: (work: () => unknown) => void] {
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const run = useCallback((work: () => unknown) => {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    let started: unknown
    try {
      started = work() // at once, so the press feels immediate
    } catch {
      started = undefined
    }
    void Promise.resolve(started)
      .catch(() => undefined)
      .finally(() => {
        inFlight.current = false
        setBusy(false)
      })
  }, [])
  return [busy, run]
}
