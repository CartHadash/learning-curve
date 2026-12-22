import type { CSSProperties, JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { ProfileView } from '../../../shared/ipc'
import { fullName } from '../subjects/errors'

/** "May 2027" from "2027-05-04", in the app's language. */
function examMonth(date: string, language: string): string {
  const d = new Date(`${date.slice(0, 10)}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return date
  return new Intl.DateTimeFormat(language, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(d)
}

/**
 * Screen 3 of first-run setup (design 2026-12-04, §4): what Claude settled, under its last
 * message. His subjects in their colours, whole however long (they wrap, never cut), the exam
 * month and the tutoring style, and the way into the app. A correction typed below goes back to
 * Claude, and the card is drawn again when it finishes.
 */
export function SetupSummary({
  profile,
  personaName,
  onStart
}: {
  profile: ProfileView
  /** The tutoring style's display name; null leaves it out. */
  personaName: string | null
  onStart: () => void
}): JSX.Element {
  const { t, i18n } = useTranslation()
  const facts = [
    profile.examDate
      ? t('setup.summary.exams', { month: examMonth(profile.examDate, i18n.language) })
      : null,
    personaName ? t('setup.summary.style', { persona: personaName }) : null
  ].filter((x): x is string => x !== null)

  return (
    <section className="setup-summary" aria-label={t('setup.summary.label')}>
      <ul className="setup-subjects" aria-label={t('setup.summary.subjects')}>
        {profile.subjects.map((s, i) => (
          <li key={`${s.name}-${i}`} className="setup-subject">
            <span>{fullName(s)}</span>
            <span
              className="setup-subject-dot"
              aria-hidden="true"
              style={s.colour ? ({ '--dot': s.colour } as CSSProperties) : undefined}
            />
          </li>
        ))}
      </ul>
      {facts.length > 0 && <p className="setup-facts">{facts.join(' · ')}</p>}
      <div className="setup-summary-foot">
        <p className="setup-note">{t('setup.summary.change')}</p>
        <button className="btn btn-ink setup-action" onClick={onStart}>
          {t('setup.summary.start')}
        </button>
      </div>
    </section>
  )
}
