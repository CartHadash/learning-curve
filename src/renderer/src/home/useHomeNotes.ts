import { useEffect, useState } from 'react'
import type { OwnNote } from '../../../core/home/own-notes'
import type { WeekDay } from '../../../core/home/week'

/** `thrown`: the questions he threw away, by `questionKey`. */
export interface HomeNotes {
  own: OwnNote[]
  week: WeekDay[]
  studying?: boolean
  thrown?: string[]
}

/**
 * His own margin notes and this week's days (start screen and living graph design 2026-12-04),
 * read when mounted and again whenever the window regains focus, so a review done elsewhere or a
 * new day shows without a reload.
 */
export function useHomeNotes(): HomeNotes | null {
  const [value, setValue] = useState<HomeNotes | null>(null)
  useEffect(() => {
    let live = true
    const load = (): void => {
      void window.lc.invoke('home:notes', undefined).then(
        (v) => live && setValue(v),
        () => undefined
      )
    }
    load()
    window.addEventListener('focus', load)
    return () => {
      live = false
      window.removeEventListener('focus', load)
    }
  }, [])
  return value
}
