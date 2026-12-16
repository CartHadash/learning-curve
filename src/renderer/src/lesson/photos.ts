import { useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MAX_PHOTOS_PER_ANSWER } from '../../../core/engine/clean-answer'

/** Photos per answer: enough for several pages of working. */
export const MAX_PHOTOS = MAX_PHOTOS_PER_ANSWER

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
  // Photos still being saved count too, so two quick drops can't go past the limit together.
  const saving = useRef(0)

  const add = useCallback(
    (files: File[]) => {
      const all = files.filter(isImage)
      const room = Math.max(0, MAX_PHOTOS - photos.length - saving.current)
      const images = all.slice(0, room)
      // Said plainly when some are left out: too many, or not photos at all.
      const note =
        all.length > room
          ? t('lesson.photos.too_many', { max: MAX_PHOTOS })
          : all.length < files.length
            ? t('lesson.photos.only_photos', { max: MAX_PHOTOS })
            : null
      setError(note)
      if (!images.length) return
      setBusy(true)
      saving.current += images.length
      let left = images.length
      void (async () => {
        try {
          for (const f of images) {
            const { path } = await window.lc.invoke('uploads:save', {
              name: f.name || 'pasted.png',
              bytes: new Uint8Array(await f.arrayBuffer())
            })
            left -= 1
            saving.current -= 1
            setPhotos((p) => [...p, path].slice(0, MAX_PHOTOS))
          }
        } catch (e) {
          setError(
            String(e instanceof Error ? e.message : e).replace(
              /^Error invoking remote method '[^']+': (Error: )?/,
              ''
            )
          )
        } finally {
          saving.current -= left
          if (saving.current <= 0) setBusy(false)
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
    remove: (path) => {
      setPhotos((p) => p.filter((x) => x !== path))
      setError(null)
    },
    reset: () => {
      setPhotos([])
      setError(null)
    }
  }
}
