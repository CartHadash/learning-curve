import { useEffect, useState } from 'react'
import type { KitId } from '../../../core/code/languages'
import type { KitStatus } from '../../../core/code/kit-status'
import { KIT_EVENT } from '../../../shared/ipc'

/** Kits the app downloads or Apple installs: the ones whose state can change while he watches. */
const WATCHED: KitId[] = ['xcode', 'rust', 'java', 'dotnet']

/** A kit's state, kept up to date while it installs. */
export function useKitStatus(kit: KitId | null): KitStatus | null {
  const [status, setStatus] = useState<KitStatus | null>(null)
  useEffect(() => {
    if (!kit || !WATCHED.includes(kit)) return
    let live = true
    void window.lc.invoke('code:kit', { kit }).then((s) => {
      if (live && s) setStatus(s)
    })
    const off = window.lc.on(KIT_EVENT, (s) => {
      if (s.kit === kit) setStatus(s)
    })
    return () => {
      live = false
      off()
    }
  }, [kit])
  // Only this kit's: a status kept from the language before is not shown.
  return status?.kit === kit ? status : null
}
