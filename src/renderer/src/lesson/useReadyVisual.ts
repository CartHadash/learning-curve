import { useCallback, useEffect, useRef, useState } from 'react'
import type { Demo } from '../../../core/types'

/**
 * Notices a visual that finishes while its card is out of view, so the lesson can say it is ready
 * instead of leaving him to find it. Seeing the card, however he gets there, settles it.
 */
export function useReadyVisual(demos: readonly Demo[]): {
  /** The newest finished visual he hasn't seen yet. */
  ready: Demo | null
  /** For each card: whether it is on screen. */
  onInView: (id: string, inView: boolean) => void
  settle: (id: string) => void
} {
  const inView = useRef(new Set<string>())
  const statuses = useRef(new Map<string, Demo['status']>())
  const [unseen, setUnseen] = useState<readonly string[]>([])

  const settle = useCallback(
    (id: string) => setUnseen((u) => (u.includes(id) ? u.filter((x) => x !== id) : u)),
    []
  )
  const onInView = useCallback(
    (id: string, now: boolean) => {
      if (!now) return void inView.current.delete(id)
      inView.current.add(id)
      settle(id)
    },
    [settle]
  )

  useEffect(() => {
    const before = statuses.current
    const finished = demos.filter(
      (d) =>
        d.status === 'done' &&
        before.get(d.id) === 'pending' &&
        d.shownSeq !== null &&
        !inView.current.has(d.id)
    )
    statuses.current = new Map(demos.map((d) => [d.id, d.status]))
    if (finished.length) setUnseen((u) => [...u, ...finished.map((d) => d.id)])
  }, [demos])

  const newest = unseen.at(-1)
  return { ready: demos.find((d) => d.id === newest) ?? null, onInView, settle }
}
