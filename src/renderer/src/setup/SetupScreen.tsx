import { useEffect, useState, type JSX } from 'react'
import type { Session } from '../../../core/types'
import { SetupConversation } from './SetupConversation'
import { TitleBar } from '../components/TitleBar'
import { Welcome } from './Welcome'
import './setup.css'

/**
 * The conversation he left for the welcome page, whether its summary was showing, and whether
 * the page opens on the AI chooser (the AI refused its key).
 */
interface Left {
  sessionId: string
  finished: boolean
  chooseAi?: boolean
}

type Phase =
  | { kind: 'welcome'; left?: Left }
  | { kind: 'resuming' }
  | { kind: 'conversation'; session: Session; finished: boolean }

/**
 * First-run setup, shown instead of the app (first-run setup design 2026-12-04): the welcome page,
 * then the conversation and its summary card, then the app (`onDone`, which opens the start
 * screen). A setup left unfinished last time goes straight back to its conversation, and a
 * sign-in, plan or key problem there leads back to the welcome page (on its AI chooser for a
 * refused key), whose Continue brings back the same conversation (and its summary card, if it had one) and runs the failed turn again.
 */
export function SetupScreen({
  sessionId,
  session,
  onDone
}: {
  sessionId: string | null
  /** A conversation already started (Run setup again): it opens straight away. */
  session?: Session
  onDone: () => void
}): JSX.Element {
  const [phase, setPhase] = useState<Phase>(
    session
      ? { kind: 'conversation', session, finished: false }
      : sessionId
        ? { kind: 'resuming' }
        : { kind: 'welcome' }
  )

  useEffect(() => {
    if (phase.kind !== 'resuming' || !sessionId) return
    let live = true
    // Opening the app only shows the conversation: no turn is sent until he asks (Retry).
    void window.lc.invoke('setup:begin', { sessionId }).then(
      (session) => live && setPhase({ kind: 'conversation', session, finished: false }),
      // It couldn't be picked up again: the welcome page can start it.
      () => live && setPhase({ kind: 'welcome' })
    )
    return () => {
      live = false
    }
  }, [phase.kind, sessionId])

  return (
    <div className="setup-page">
      <TitleBar />
      {phase.kind === 'welcome' && (
        <Welcome
          back={phase.left?.sessionId ?? null}
          chooseAi={phase.left?.chooseAi}
          onDone={onDone}
          onBegun={(session) =>
            setPhase({
              kind: 'conversation',
              session,
              finished: phase.left?.sessionId === session.id && phase.left.finished
            })
          }
        />
      )}
      {phase.kind === 'conversation' && (
        <SetupConversation
          key={phase.session.id}
          session={phase.session}
          finished={phase.finished}
          onDone={onDone}
          onSignIn={(finished, chooseAi) =>
            setPhase({
              kind: 'welcome',
              left: { sessionId: phase.session.id, finished, chooseAi }
            })
          }
        />
      )}
    </div>
  )
}
