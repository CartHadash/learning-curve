import { useEffect, useId, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { clean } from '../subjects/errors'

/**
 * Under a finished lesson (fix round 2026-12-13): go on in one of the two directions the tutor
 * suggested at the end, or in his own. It sits where the message box sits (the same `.composer`
 * pinning, ground and fade). Choosing one opens teaching again on the same plan, so the message
 * box comes back and the tree grows the new steps.
 */
export function ContinueLesson({ sessionId }: { sessionId: string }): JSX.Element {
  const { t } = useTranslation()
  const titleId = useId()
  const [next, setNext] = useState<string[]>([])
  const [own, setOwn] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    void window.lc.invoke('lesson:directions', { sessionId }).then(
      (v) => {
        if (live && Array.isArray(v)) setNext(v)
      },
      () => undefined
    )
    return () => {
      live = false
    }
  }, [sessionId])

  const go = (direction: string): void => {
    const d = direction.trim()
    if (!d || busy) return
    setBusy(true)
    setError(null)
    void window.lc
      .invoke('lesson:extend', { sessionId, direction: d })
      .catch((e: unknown) => setError(clean(e)))
      .finally(() => setBusy(false))
  }

  return (
    <section className="composer lesson-continue" aria-labelledby={titleId}>
      <h2 id={titleId} className="lesson-continue-title">
        {t('lesson.continue.title')}
      </h2>
      <div className="lesson-continue-choices">
        {next.map((d) => (
          <button key={d} type="button" className="btn" disabled={busy} onClick={() => go(d)}>
            {d}
          </button>
        ))}
        <form
          className="lesson-continue-own"
          onSubmit={(e) => {
            e.preventDefault()
            go(own)
          }}
        >
          <input
            value={own}
            maxLength={200}
            disabled={busy}
            placeholder={t('lesson.continue.own')}
            aria-label={t('lesson.continue.own')}
            onChange={(e) => setOwn(e.target.value)}
          />
          {own.trim() && (
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {t('lesson.continue.go')}
            </button>
          )}
        </form>
      </div>
      {error && <p className="error-text">{error}</p>}
    </section>
  )
}
