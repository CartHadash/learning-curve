import type { JSX } from 'react'

/** Shows the Claude Code sign-in problem (if any), rendering `backticked` parts as code. */
export function SignInBanner({ message }: { message: string | null }): JSX.Element | null {
  if (!message) return null
  const parts = message.split('`')
  return (
    <div className="banner" role="status">
      {parts.map((p, i) => (i % 2 === 1 ? <code key={i}>{p}</code> : <span key={i}>{p}</span>))}
    </div>
  )
}
