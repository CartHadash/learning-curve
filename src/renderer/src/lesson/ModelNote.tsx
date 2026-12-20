import { useContext, useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { CATALOGUE, menuModels } from '../../../core/ai/providers'
import { modelNote } from '../../../core/ai/model-note'
import type { ModelId } from '../../../core/lesson/lesson-options'
import { isFreePlan } from '../../../core/setup/sign-in-plan'
import { AiContext } from '../ai/AiContext'
import './model-note.css'

/** "Don't show again", for every project; and "Not now", for one (kept on this Mac, in the window). */
const OFF_KEY = 'lc.modelNote.off'
const seenKey = (sessionId: string): string => `lc.modelNote.seen.${sessionId}`

function read(key: string): boolean {
  try {
    return window.localStorage.getItem(key) !== null
  } catch {
    return false
  }
}
function write(key: string): void {
  try {
    window.localStorage.setItem(key, '1')
  } catch {
    // Not remembered this time.
  }
}

/**
 * A quiet, dismissible note above a project's message box (v0.3.0 design, "His answers" 3): a
 * local model or ChatGPT is pointed to Claude, and the lightest model to the standard one. It is
 * never a modal and blocks nothing. "Not now" hides it for this project, "Don't show again" for
 * every project.
 */
export function ModelNote({
  sessionId,
  model
}: {
  sessionId: string
  model: ModelId
}): JSX.Element | null {
  const { t } = useTranslation()
  const ai = useContext(AiContext)
  // An AI not known yet counts as Claude on his own login, which is how every install starts.
  const provider = ai?.active ?? 'claude-sub'
  const [gone, setGone] = useState(() => read(OFF_KEY) || read(seenKey(sessionId)))
  // Claude's own plan decides whether the lightest model is all he has; asked only when it matters.
  const [free, setFree] = useState(false)
  const lightestOnClaude = provider === 'claude-sub' && model === 'haiku' && !gone
  useEffect(() => {
    if (!lightestOnClaude) return
    let live = true
    void Promise.resolve(window.lc.invoke('claude:status', undefined)).then(
      (r) => live && setFree(isFreePlan(r?.status?.plan)),
      () => undefined
    )
    return () => {
      live = false
    }
  }, [lightestOnClaude])

  const kind = modelNote({
    provider,
    local: CATALOGUE[provider].local,
    tier: model,
    freePlan: free,
    dismissed: gone
  })
  if (!kind) return null

  const tiers = menuModels(ai)
  // The standard model of the AI in use: Sonnet while Claude teaches, else the provider's own.
  const standard = tiers?.standard || t('app.models.sonnet.label')
  const text =
    kind === 'use-claude'
      ? t('app.model_note.use_claude')
      : kind === 'lightest-free'
        ? t('app.model_note.lightest_free')
        : t('app.model_note.lightest', { model: standard })

  return (
    <div className="model-note" role="note">
      <p>{text}</p>
      <div className="model-note-actions">
        <button
          type="button"
          className="btn btn-quiet btn-small"
          onClick={() => {
            write(seenKey(sessionId))
            setGone(true)
          }}
        >
          {t('app.model_note.not_now')}
        </button>
        <button
          type="button"
          className="btn btn-quiet btn-small"
          onClick={() => {
            write(OFF_KEY)
            setGone(true)
          }}
        >
          {t('app.model_note.never')}
        </button>
      </div>
    </div>
  )
}
