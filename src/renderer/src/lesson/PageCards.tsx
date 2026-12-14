import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { PageRef } from '../../../core/types'
import { isTextFile } from '../../../core/library/text-files'

/** "loops.py" → "PY": the badge on a code or text file's card. */
const kindOf = (name: string): string => (/\.([^.]+)$/.exec(name)?.[1] ?? '').toUpperCase()

/**
 * The pages of his library the teacher read or looked at for this message, as small pictures, so he
 * sees what it is drawing on. Pictures come from lc-page://file-<id>/<page>, drawn on his Mac. A code
 * or text file has no picture: its card shows the file's type and which part was read, and opens
 * the file itself.
 */
export function PageCards({
  refs,
  onOpenFile
}: {
  refs: PageRef[]
  onOpenFile: (fileId: number) => void
}): JSX.Element | null {
  const { t } = useTranslation()
  const [open, setOpen] = useState<PageRef | null>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const shown = refs.filter((r) => r.name !== null)
  if (!shown.length) return null
  return (
    <div className="page-cards">
      {shown.map((r) =>
        isTextFile(r.name!) ? (
          <button
            key={r.id}
            className="page-card page-card-text"
            aria-label={t('lesson.page_cards.part_label', { name: r.name, page: r.page })}
            onClick={() => onOpenFile(r.fileId)}
          >
            <span className="page-card-kind" aria-hidden="true">
              {kindOf(r.name!)}
            </span>
            <span className="page-card-caption">
              <span className="page-card-name">{r.name}</span>
              <span className="muted">{t('lesson.page_cards.part', { page: r.page })}</span>
            </span>
          </button>
        ) : (
          <button
            key={r.id}
            className="page-card"
            aria-label={t('lesson.page_cards.page_label', { name: r.name, page: r.page })}
            onClick={() => setOpen(r)}
          >
            <img
              src={`lc-page://file-${r.fileId}/${r.page}`}
              alt={t('lesson.page_cards.page_label', { name: r.name, page: r.page })}
            />
            <span className="page-card-caption">
              <span className="page-card-name">{r.name?.replace(/\.pdf$/i, '')}</span>
              <span className="muted">{t('lesson.page_cards.page_short', { page: r.page })}</span>
            </span>
          </button>
        )
      )}
      {open && (
        <div
          className="page-viewer"
          role="dialog"
          aria-modal="true"
          aria-label={t('lesson.page_cards.page_label', { name: open.name, page: open.page })}
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(null)
          }}
        >
          <figure>
            <img
              src={`lc-page://file-${open.fileId}/${open.page}?size=large`}
              alt={t('lesson.page_cards.page_label', { name: open.name, page: open.page })}
            />
            <figcaption>
              <span>{t('lesson.page_cards.page_label', { name: open.name, page: open.page })}</span>
              <button className="btn btn-quiet" onClick={() => onOpenFile(open.fileId)}>
                {t('lesson.page_cards.open_in_preview')}
              </button>
              <button className="btn btn-quiet" onClick={() => setOpen(null)}>
                {t('common.close')}
              </button>
            </figcaption>
          </figure>
        </div>
      )}
    </div>
  )
}
