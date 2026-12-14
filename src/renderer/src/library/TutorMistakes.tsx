import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { SLIP_KINDS, slipsMarkdown, type SlipRow } from '../../../core/slips/slips'
import { clean } from '../subjects/errors'

const COPIED_MS = 2000

/**
 * Settings › Your data › Tutor mistakes (mistake log 2026-12-14): the slips the tutor noted and
 * the replies he marked as wrong, newest first. Nothing is sent: he can copy them as Markdown.
 */
export function TutorMistakes(props: { onBack: () => void }): JSX.Element {
  const { t, i18n } = useTranslation()
  const [slips, setSlips] = useState<SlipRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  // "Copied." shows for a moment, as the code blocks' copy button does.
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied])

  useEffect(() => {
    let live = true
    void window.lc.invoke('slips:list', undefined).then(
      (r) => live && setSlips(r),
      (e: unknown) => live && setError(clean(e))
    )
    return () => {
      live = false
    }
  }, [])

  const when = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' })
  const kind = Object.fromEntries(
    SLIP_KINDS.map((k) => [k, t(`settings.mistakes.kind.${k}`)])
  ) as Record<(typeof SLIP_KINDS)[number], string>

  const remove = (id: number): void => {
    setError(null)
    void window.lc.invoke('slips:delete', { id }).then(
      () => setSlips((s) => (s ?? []).filter((x) => x.id !== id)),
      (e: unknown) => setError(clean(e))
    )
  }

  const copy = async (): Promise<void> => {
    const text = slipsMarkdown(slips ?? [], {
      title: t('settings.mistakes.title'),
      tutor: t('settings.mistakes.tutor'),
      learner: t('settings.mistakes.learner'),
      kind,
      lesson: t('settings.mistakes.col_lesson'),
      noLesson: t('settings.mistakes.deleted_lesson'),
      model: t('settings.mistakes.col_model'),
      fix: t('settings.mistakes.fix'),
      reply: t('settings.mistakes.reply'),
      noNote: t('settings.mistakes.no_note')
    })
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch {
      // The clipboard refused (no focus or no permission): nothing to show.
    }
  }

  return (
    <section className="usage-report" aria-labelledby="tutor-mistakes-title">
      <div>
        <button className="btn btn-quiet btn-small" onClick={props.onBack}>
          {t('settings.mistakes.back')}
        </button>
      </div>
      <h2 id="tutor-mistakes-title">{t('settings.mistakes.title')}</h2>
      <p className="setting-intro">{t('settings.mistakes.intro')}</p>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {slips &&
        (slips.length === 0 ? (
          <p className="setting-note muted">{t('settings.mistakes.empty')}</p>
        ) : (
          <>
            <div className="setting-rows usage-sheet">
              <table className="library-table" aria-label={t('settings.mistakes.title')}>
                <thead>
                  <tr>
                    <th scope="col">{t('settings.mistakes.col_when')}</th>
                    <th scope="col">{t('settings.mistakes.col_lesson')}</th>
                    <th scope="col">{t('settings.mistakes.col_model')}</th>
                    <th scope="col">{t('settings.mistakes.col_what')}</th>
                    <th scope="col">
                      <span className="visually-hidden">{t('settings.mistakes.delete')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {slips.map((s) => (
                    <tr key={s.id}>
                      <td className="slip-when">{when.format(new Date(s.at))}</td>
                      <td>{s.lesson ?? t('settings.mistakes.deleted_lesson')}</td>
                      <td>{s.model ?? ''}</td>
                      <td>
                        <span className="muted">
                          {s.source === 'tutor'
                            ? t('settings.mistakes.tutor')
                            : t('settings.mistakes.learner')}
                          {' · '}
                          {kind[s.kind]}
                        </span>
                        <br />
                        {s.what || t('settings.mistakes.no_note')}
                        {s.fix && (
                          <>
                            <br />
                            <span className="muted">
                              {t('settings.mistakes.fix')}: {s.fix}
                            </span>
                          </>
                        )}
                      </td>
                      <td>
                        <button
                          className="btn btn-quiet btn-small"
                          aria-label={t('settings.mistakes.delete_label')}
                          onClick={() => remove(s.id)}
                        >
                          {t('settings.mistakes.delete')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="idea-actions">
              <button className="btn" onClick={() => void copy()}>
                {t('settings.mistakes.copy')}
              </button>
            </div>
            {copied && (
              <p className="setting-note" role="status">
                {t('settings.mistakes.copied')}
              </p>
            )}
          </>
        ))}
    </section>
  )
}
