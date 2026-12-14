import { useEffect, useState } from 'react'

function query(q: string): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.(q).matches
}

/** Follows a CSS media query live, e.g. macOS switching to dark mode at sunset. */
export function useMediaQuery(q: string): boolean {
  const [matches, setMatches] = useState(() => query(q))
  useEffect(() => {
    const mql = window.matchMedia?.(q)
    if (!mql) return
    const update = (): void => setMatches(mql.matches)
    update()
    mql.addEventListener('change', update)
    return () => mql.removeEventListener('change', update)
  }, [q])
  return matches
}

/** Day or night follows the system setting; reduced motion stills the scene. */
export function useAppearance(): { night: boolean; reducedMotion: boolean } {
  return {
    night: useMediaQuery('(prefers-color-scheme: dark)'),
    reducedMotion: useMediaQuery('(prefers-reduced-motion: reduce)')
  }
}
