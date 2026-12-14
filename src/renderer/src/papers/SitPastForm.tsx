import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { clean } from '../subjects/errors'
import { useBusy } from '../components/useBusy'

/** Sit one of his past papers as printed: choose the time and calculator, then it opens. */
export function SitPastForm({
  pastPaper,
  onOpen,
  onCancel
}: {
  pastPaper: { id: number; subject: string; paper: string; session: string; marks: number }
  onOpen: (paperId: string) => void
  onCancel: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const [minutes, setMinutes] = useState(String(Math.min(240, Math.max(5, pastPaper.marks || 60))))
  const [calculator, setCalculator] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, run] = useBusy()
  return (
    <div className="paper-form sit-past">
      <h2>{t('papers.sit_past.title', { session: pastPaper.session, paper: pastPaper.paper })}</h2>
      <p className="muted">{t('papers.sit_past.intro')}</p>
      <div className="paper-form-grid">
        <label>
          <span>{t('papers.fields.minutes')}</span>
          <input inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        </label>
        <label className="check-label">
          <input
            type="checkbox"
            checked={calculator}
            onChange={(e) => setCalculator(e.target.checked)}
          />
          <span>{t('papers.fields.calculator_allowed')}</span>
        </label>
      </div>
      {error && <p className="error-text">{error}</p>}
      <div className="idea-actions">
        <button
          className="btn btn-primary"
          disabled={busy}
          onClick={() =>
            run(() =>
              window.lc
                .invoke('papers:from-past', {
                  pastPaperId: pastPaper.id,
                  minutes: Number(minutes),
                  calculator
                })
                .then(
                  (p) => onOpen(p.id),
                  (e: unknown) => setError(clean(e))
                )
            )
          }
        >
          {t('papers.sit_past.make')}
        </button>
        <button className="btn btn-quiet" onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </div>
    </div>
  )
}
