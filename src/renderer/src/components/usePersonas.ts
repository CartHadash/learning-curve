import { useCallback, useEffect, useState } from 'react'
import type { PersonaList } from '../../../core/personas/persona'

const isList = (v: unknown): v is PersonaList =>
  typeof v === 'object' && v !== null && Array.isArray((v as PersonaList).entries)

/**
 * Every tutor persona and his default (tutor personas design 2026-12-03), read again whenever the
 * window comes back, so a persona file he just saved in Finder appears without a restart. Null
 * until the first answer.
 */
export function usePersonas(): { list: PersonaList | null; reload: () => void } {
  const [list, setList] = useState<PersonaList | null>(null)
  const reload = useCallback(() => {
    void window.lc.invoke('personas:list', undefined).then(
      (v) => {
        if (isList(v)) setList(v)
      },
      () => undefined
    )
  }, [])
  useEffect(() => {
    reload()
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [reload])
  return { list, reload }
}
