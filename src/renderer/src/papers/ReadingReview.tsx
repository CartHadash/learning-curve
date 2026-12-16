import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { answerKey } from '../../../core/papers/attempt'
import type { AttemptDetail } from '../../../shared/ipc'
import { Glyph } from '../components/icons'
import { useBusy } from '../components/useBusy'
import { photoUrl } from '../lesson/photos'

/**
 * Read first, mark second. His photographed answers are written out; he checks each write-out
 * beside its photo, puts right what was misread (the unclear bits are flagged), and only then
 * are they marked. What he changes stays on his Mac and helps the next reading.
 */
export function ReadingReview({ detail }: { detail: AttemptDetail }): JSX.Element {
  const { t } = useTranslation()
  const { attempt, questions } = detail
  const reading = attempt.reading ?? []
  const [texts, setTexts] = useState<Record<string, string>>(() =>
    Object.fromEntries(reading.map((r) => [answerKey(r.questionId, r.label), r.text]))
  )
  const [reported, setReported] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [busy, run] = useBusy()

  if (attempt.status === 'reading')
    return (
      <div className="reading-review">
        <h1 className="reading-title">{t('papers.reading.title')}</h1>
        <p className="muted">{t('papers.reading.reading_now')}</p>
      </div>
    )

  const fail = (e: unknown): void =>
    setError(
      String(e instanceof Error ? e.message : e).replace(
        /^Error invoking remote method '[^']+': (Error: )?/,
        ''
      )
    )
  const read = questions.filter((q) => reading.some((r) => r.questionId === q.id))
  const unsure = reading.reduce((n, r) => n + r.unsure.length, 0)

  return (
    <div className="reading-review">
      <h1 className="reading-title">{t('papers.reading.title')}</h1>
      <p className="muted reading-intro">
        {t('papers.reading.intro')}{' '}
        {unsure > 0 && t('papers.reading.unsure_count', { count: unsure })}
      </p>
      {read.map((q) => (
        <section key={q.id} className="reading-question">
          <div className="reading-photos">
            {(attempt.photos[q.id] ?? []).map((p, i) => (
              <a key={p} href={photoUrl(p)} target="_blank" rel="noreferrer">
                <img
                  src={photoUrl(p)}
                  alt={t('papers.reading.photo_alt', { position: q.position, n: i + 1 })}
                />
              </a>
            ))}
          </div>
          <div className="reading-parts">
            <h2>{t('papers.paper.question', { position: q.position })}</h2>
            {q.parts.map((p) => {
              const key = answerKey(q.id, p.label)
              const r = reading.find((x) => x.questionId === q.id && x.label === p.label)
              if (!r) return null
              const changed = (texts[key] ?? '') !== r.text
              return (
                <div key={p.label} className="reading-part">
                  <label>
                    <span className="field-label">
                      {q.parts.length > 1
                        ? t('papers.reading.part', { label: p.label })
                        : t('papers.reading.answer')}
                    </span>
                    <textarea
                      rows={Math.min(10, Math.max(2, (texts[key] ?? '').split('\n').length + 1))}
                      value={texts[key] ?? ''}
                      placeholder={t('papers.reading.blank')}
                      onChange={(e) => setTexts((all) => ({ ...all, [key]: e.target.value }))}
                    />
                  </label>
                  {r.unsure.length > 0 && !changed && (
                    <ul className="reading-unsure" aria-label={t('papers.reading.unsure_label')}>
                      {r.unsure.map((u) => (
                        <li key={u}>
                          <Glyph name="flag" size={14} />
                          {t('papers.reading.unsure', { text: u })}
                        </li>
                      ))}
                    </ul>
                  )}
                  {reported.has(key) ? (
                    <p className="reading-reported muted">{t('papers.reading.reported')}</p>
                  ) : (
                    changed && (
                      <button
                        className="link-button reading-report"
                        onClick={() =>
                          void window.lc
                            .invoke('papers:report-reading', {
                              id: attempt.id,
                              questionId: q.id,
                              label: p.label,
                              text: texts[key] ?? ''
                            })
                            .then(() => setReported((s) => new Set(s).add(key)), fail)
                        }
                      >
                        {t('papers.reading.report')}
                      </button>
                    )
                  )}
                </div>
              )
            })}
          </div>
        </section>
      ))}
      <div className="reading-actions">
        <button
          className="btn btn-primary"
          disabled={busy}
          onClick={() =>
            run(() =>
              window.lc
                .invoke('papers:approve-reading', {
                  id: attempt.id,
                  reading: reading.map((r) => ({
                    questionId: r.questionId,
                    label: r.label,
                    text: texts[answerKey(r.questionId, r.label)] ?? r.text
                  }))
                })
                .catch(fail)
            )
          }
        >
          {t('papers.reading.approve')}
        </button>
        <span className="muted">{t('papers.reading.approve_note')}</span>
      </div>
      {error && <p className="error-text">{error}</p>}
    </div>
  )
}
