import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { LessonSheet } from '../../../core/types'
import { MarkdownMath } from './MarkdownMath'

const errorText = (e: unknown): string =>
  String(e instanceof Error ? e.message : e).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  )

/**
 * A lesson's one-page summary sheet (study tools design §6). Made only when he presses the button
 * (it uses his Claude usage), kept with the lesson, and saved as a PDF on request.
 */
export function SummarySheet({
  sessionId,
  onClose
}: {
  sessionId: string
  onClose: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const [sheet, setSheet] = useState<LessonSheet | null | undefined>(undefined)
  const [busy, setBusy] = useState<'make' | 'pdf' | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  // The latest onClose, so a new function on every lesson re-render doesn't re-run the effect.
  const closeFn = useRef(onClose)
  useEffect(() => {
    closeFn.current = onClose
  })

  useEffect(() => {
    void window.lc.invoke('sheet:get', { sessionId }).then((s) => setSheet(s ?? null))
  }, [sessionId])
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') closeFn.current()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      previous?.focus()
    }
  }, [])

  async function make(): Promise<void> {
    setBusy('make')
    setNote(null)
    try {
      setSheet(await window.lc.invoke('sheet:make', { sessionId }))
    } catch (e) {
      setNote(errorText(e))
    } finally {
      setBusy(null)
    }
  }

  async function pdf(): Promise<void> {
    setBusy('pdf')
    setNote(null)
    try {
      const path = await window.lc.invoke('sheet:pdf', { sessionId })
      if (path) setNote(t('lesson.summary.saved_to', { path }))
    } catch (e) {
      setNote(errorText(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="sheet-backdrop summary-backdrop" onClick={onClose}>
      <div
        className="summary-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={t('lesson.summary.title')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="summary-actions">
          {sheet && (
            <button className="btn" disabled={busy !== null} onClick={() => void pdf()}>
              {busy === 'pdf' ? t('lesson.summary.saving') : t('lesson.summary.save_pdf')}
            </button>
          )}
          {sheet && (
            <button className="btn" disabled={busy !== null} onClick={() => void make()}>
              {busy === 'make' ? t('lesson.summary.writing') : t('lesson.summary.make_again')}
            </button>
          )}
          <button ref={closeRef} className="btn" onClick={onClose}>
            {t('common.close')}
          </button>
        </div>
        {note && <p className="summary-note muted">{note}</p>}
        {sheet === undefined ? null : sheet ? (
          <article className="summary-body md">
            <MarkdownMath markdown={sheet.markdown} />
          </article>
        ) : (
          <div className="summary-empty">
            <p>{t('lesson.summary.intro')}</p>
            <button
              className="btn btn-primary"
              disabled={busy !== null}
              onClick={() => void make()}
            >
              {busy === 'make' ? t('lesson.summary.writing_sheet') : t('lesson.summary.make')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
