import { Component, type ErrorInfo, type JSX, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/**
 * If a screen fails while drawing, it says so (with what went wrong and a way back) instead of
 * leaving the window blank. Keyed by the screen it wraps, so moving elsewhere starts it fresh.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('A screen failed to draw', error, info.componentStack)
  }

  render(): JSX.Element | ReactNode {
    const { error } = this.state
    if (!error) return this.props.children
    return <ScreenError error={error} onRetry={() => this.setState({ error: null })} />
  }
}

/** The failed screen's message (a function component, so it can use the dictionaries). */
function ScreenError({ error, onRetry }: { error: Error; onRetry: () => void }): JSX.Element {
  const { t } = useTranslation()
  return (
    <div className="screen-error" role="alert">
      <h2>{t('app.error_boundary.title')}</h2>
      <p>{t('app.error_boundary.body')}</p>
      <pre>{error.message}</pre>
      <button className="btn" onClick={onRetry}>
        {t('app.error_boundary.retry')}
      </button>
    </div>
  )
}
