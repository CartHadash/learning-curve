import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { TurnState } from '../../../core/types'
import { SignInBanner } from '../components/SignInBanner'

/**
 * While Claude is answering: a quiet indicator. After an error: the plain-English fix and Retry,
 * and after a used-up limit also a way to Settings › AI model, since another AI can carry on now.
 */
export function TurnStatus({
  turn,
  onRetry,
  onSwitchAi,
  firstTurn = false
}: {
  turn: TurnState
  onRetry: () => void
  /** Opens Settings › AI model (absent where Settings can't be reached). */
  onSwitchAi?: () => void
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
        {turn.errorCode === 'quota' && onSwitchAi ? (
          <div className="turn-error-actions">
            <button className="btn btn-primary" onClick={onRetry}>
              {t('lesson.turn.retry')}
            </button>
            <button className="btn btn-quiet" onClick={onSwitchAi}>
              {t('lesson.turn.switch_ai')}
            </button>
          </div>
        ) : (
          <button className="btn btn-primary" onClick={onRetry}>
            {t('lesson.turn.retry')}
          </button>
        )}
      </div>
    )
  return null
}
