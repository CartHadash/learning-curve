import { useEffect, useState } from 'react'
import { DEFAULT_LESSON_SIZE, type LessonSize } from '../../../core/lesson/lesson-size'

/** The lesson text size he chose (saved in the app's settings), and a way to change it. */
export function useLessonSize(): [LessonSize, (s: LessonSize) => void] {
  const [size, setSize] = useState<LessonSize>(DEFAULT_LESSON_SIZE)
  useEffect(() => {
    let live = true
    void window.lc
      .invoke('settings:lesson-size', undefined)
      .then((s) => {
        if (live && s) setSize(s)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])
  const choose = (s: LessonSize): void => {
    setSize(s)
    void window.lc.invoke('settings:set-lesson-size', { size: s }).catch(() => undefined)
  }
  return [size, choose]
}
