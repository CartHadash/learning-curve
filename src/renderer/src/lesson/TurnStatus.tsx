import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { TurnState } from '../../../core/types'
import { SignInBanner } from '../components/SignInBanner'

/** While Claude is answering: a quiet indicator. After an error: the plain-English fix and Retry. */
export function TurnStatus({
  turn,
  onRetry,
  firstTurn = false
}: {
  turn: TurnState
  onRetry: () => void
  /** No answer has been given yet, so Claude is starting the lesson rather than reading one. */
  firstTurn?: boolean
}): JSX.Element | null {
  const { t } = useTranslation()
  if (turn.status === 'running')
    return (
      <div className="turn-running" role="status">
        <span className="pulse" aria-hidden="true" />
        {firstTurn ? t('lesson.turn.getting_started') : t('lesson.turn.thinking_reply')}
      </div>
    )
  if (turn.status === 'error')
    return (
      <div className="turn-error">
        <SignInBanner message={turn.error ?? t('lesson.turn.went_wrong')} />
        <button className="btn btn-primary" onClick={onRetry}>
          {t('lesson.turn.retry')}
        </button>
      </div>
    )
  return null
}
