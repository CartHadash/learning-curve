import { useId, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { MAX_PHOTOS, photoUrl } from './photos'

/** Thumbnails of the attached photos, and the button to add more (dropping works too, and pasting
 * on a check). Up to MAX_PHOTOS; the count shows once there is one. */
export function PhotoAttach({
  photos,
  busy,
  error,
  onAdd,
  onRemove,
  disabled
}: {
  photos: string[]
  busy: boolean
  error: string | null
  onAdd: (files: File[]) => void
  onRemove: (path: string) => void
  disabled: boolean
}): JSX.Element {
  const { t } = useTranslation()
  const inputId = useId()
  const full = photos.length >= MAX_PHOTOS
  const hint = busy
    ? t('lesson.photos.adding')
    : full
      ? t('lesson.photos.full', { max: MAX_PHOTOS })
      : t('lesson.photos.or_drop')
  return (
    <div className="photo-attach">
      {photos.length > 0 && (
        <PhotoStrip photos={photos} onRemove={disabled ? undefined : onRemove} />
      )}
      <div className="photo-attach-row">
        {!full && (
          <label className="btn btn-quiet photo-add" htmlFor={inputId} aria-disabled={disabled}>
            {photos.length ? t('lesson.photos.add_another') : t('lesson.photos.add_first')}
            <input
              id={inputId}
              className="visually-hidden"
              type="file"
              accept="image/*,.heic,.heif"
              multiple
              disabled={disabled}
              aria-label={t('lesson.photos.add_first')}
              onChange={(e) => {
                onAdd([...(e.target.files ?? [])])
                e.target.value = ''
              }}
            />
          </label>
        )}
        <span className={error ? 'error-text' : 'hint'} role={error ? 'alert' : undefined}>
          {error ?? hint}
        </span>
        {photos.length > 0 && (
          <span className="photo-count">
            {t('lesson.photos.count', { n: photos.length, max: MAX_PHOTOS })}
          </span>
        )}
      </div>
    </div>
  )
}

export function PhotoStrip({
  photos,
  onRemove
}: {
  photos: string[]
  onRemove?: (path: string) => void
}): JSX.Element {
  const { t } = useTranslation()
  return (
    <ul className="photo-strip">
      {photos.map((p, i) => (
        <li key={p} className="photo-thumb">
          <img src={photoUrl(p)} alt={t('lesson.photos.photo_alt', { n: i + 1 })} />
          {onRemove && (
            <button
              type="button"
              className="source-remove photo-remove"
              aria-label={t('lesson.photos.remove', { n: i + 1 })}
              onClick={() => onRemove(p)}
            >
              ×
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}
