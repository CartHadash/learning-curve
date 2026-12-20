import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { DoneCard as Card } from '../../../core/project/project'
import { MarkdownMath } from './MarkdownMath'

/**
 * A project's "what done looks like" card (v0.3.0 design §3): the finished thing in a title and
 * a few plain points, agreed in the chat before building starts. One card per project, its latest
 * version shown; "Agreed" once he accepted it, "Changed" for a version made after that.
 */
export function DoneCard({
  card,
  pinned = false
}: {
  card: Card
  /** Shown at the top of the plan, where the line about changing it would only repeat itself. */
  pinned?: boolean
}): JSX.Element {
  const { t } = useTranslation()
  const settled = card.agreed || card.changed
  return (
    <section className="done-card" data-pinned={pinned || undefined}>
      <h2 className="done-card-title">{t('lesson.done_card.title')}</h2>
      <p className="done-card-what">
        <MarkdownMath markdown={card.title} inline />
      </p>
      <ul className="done-card-points">
        {card.points.map((p, i) => (
          <li key={i}>
            <MarkdownMath markdown={p} inline />
          </li>
        ))}
      </ul>
      <div className="done-card-foot">
        {card.changed && <span className="done-card-mark">{t('lesson.done_card.changed')}</span>}
        {card.agreed && (
          <span className="done-card-mark" data-agreed>
            {t('lesson.done_card.agreed')}
          </span>
        )}
        {!pinned && (
          <span className="done-card-hint">
            {t(settled ? 'lesson.done_card.hint' : 'lesson.done_card.propose')}
          </span>
        )}
      </div>
    </section>
  )
}
