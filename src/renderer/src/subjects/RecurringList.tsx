import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { RecurringMistake } from '../../../shared/ipc'
import { patternLabel } from '../../../core/marks/mistakes'

/** The mistake patterns that came up at least twice in his papers over the last 60 days, behind
 * a fold. */
export function RecurringList({
  recurring,
  topicName
}: {
  recurring: RecurringMistake[]
  topicName: (id: string) => string
}): JSX.Element {
  const { t } = useTranslation()
  return (
    <details className="fold recurring">
      <summary>
        <span className="fold-name">{t('library.recurring.title')}</span>
        <span className="fold-n">{recurring.length}</span>
      </summary>
      <ul className="recurring-list fold-body">
        {recurring.map((r) => (
          <li key={r.pattern}>
            <span className="recurring-name">{patternLabel(r.pattern, t)}</span>
            <span className="muted">
              {' '}
              {r.topics.length > 0
                ? t('library.recurring.line_topics', {
                    times: t('library.recurring.times', { count: r.count }),
                    lost: t('library.recurring.lost', { count: r.lost }),
                    topics: r.topics.map(topicName).join(', ')
                  })
                : t('library.recurring.line', {
                    times: t('library.recurring.times', { count: r.count }),
                    lost: t('library.recurring.lost', { count: r.lost })
                  })}
            </span>
          </li>
        ))}
      </ul>
    </details>
  )
}
