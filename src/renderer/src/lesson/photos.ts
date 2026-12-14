import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'

/** Photos per answer: enough for a page or two of working. */
export const MAX_PHOTOS = 4

/** A saved photo's address for <img>: lc-photo://upload/<year-month>/<file>, served from his uploads folder. */
export function photoUrl(path: string): string {
  return `lc-photo://upload/${path.split('/').slice(-2).map(encodeURIComponent).join('/')}`
}

const isImage = (f: File): boolean =>
  f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)

/** The photos of working attached to one answer: saved as soon as they are added. */
export function usePhotoUploads(initial: string[] = []): {
  photos: string[]
  busy: boolean
  error: string | null
  add: (files: File[]) => void
  remove: (path: string) => void
  /** Clears the list (after the answer is sent). */
  reset: () => void
} {
  const { t } = useTranslation()
  const [photos, setPhotos] = useState<string[]>(initial)
  // Photos handed in later (picked from the Inbox while the card is open) join the list.
  const initialKey = initial.join('\n')
  const [seenInitial, setSeenInitial] = useState(initialKey)
  if (initialKey !== seenInitial) {
    setSeenInitial(initialKey)
    const fresh = initial.filter((p) => !photos.includes(p))
    if (fresh.length) setPhotos([...photos, ...fresh].slice(0, MAX_PHOTOS))
  }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const add = useCallback(
    (files: File[]) => {
      const images = files.filter(isImage).slice(0, MAX_PHOTOS - photos.length)
      if (!images.length) {
        if (files.length) setError(t('lesson.photos.only_photos', { max: MAX_PHOTOS }))
        return
      }
      setBusy(true)
      setError(null)
      void (async () => {
        try {
          for (const f of images) {
            const { path } = await window.lc.invoke('uploads:save', {
              name: f.name || 'pasted.png',
              bytes: new Uint8Array(await f.arrayBuffer())
            })
            setPhotos((p) => [...p, path])
          }
        } catch (e) {
          setError(
            String(e instanceof Error ? e.message : e).replace(
              /^Error invoking remote method '[^']+': (Error: )?/,
              ''
            )
          )
        } finally {
          setBusy(false)
        }
      })()
    },
    [photos.length, t]
  )

  return {
    photos,
    busy,
    error,
    add,
    remove: (path) => setPhotos((p) => p.filter((x) => x !== path)),
    reset: () => setPhotos([])
  }
}
