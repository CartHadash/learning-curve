import { useCallback, useEffect, useRef, useState, type FormEvent, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { Session } from '../../../core/types'
import type { SignInState } from '../../../core/setup/sign-in-plan'
import { providerShort } from '../ai/names'
import { type AiView, type ProviderId } from '../../../core/ai/providers'
import { AiChooser } from '../ai/AiChooser'
import { CheckAgain } from '../ai/SubscriptionCard'
import { useCheck } from '../ai/useCheck'
import { onClaudeLogin } from '../ai/AiContext'
import { LANGUAGES, isLanguage, type Language } from '../../../shared/i18n'
import { AppMark } from '../components/AppMark'
import { chooseLanguage } from '../app/language'
import { clean } from '../subjects/errors'

/** What the card shows: a sign-in step, or "checking" before the first answer. */
type View = 'checking' | 'idle' | 'waiting' | 'signed-in' | 'free-plan' | 'failed'

/** Welcome offers every AI but Claude on his login, which the sign-in itself is for. */
const NOT_LOGIN: readonly ProviderId[] = ['claude-sub']

/** A cancelled login is his own choice: the page simply goes back to the start. */
const viewOf = (s: SignInState | null): View =>
  s === null ? 'checking' : s.step === 'failed' && s.reason === 'cancelled' ? 'idle' : s.step

/**
 * Screen 1 of first-run setup (design 2026-12-04, §2): the "l." mark, the name, the language and
 * one action, which follows the sign-in. The mark's idea dot breathes while the browser is out.
 * Where the sign-in stands still, he can choose another AI instead; once one is in use, the card
 * says so and goes straight on. Wherever no AI can teach yet, "Look around first" skips setup as
 * the conversation's "Skip for now" does, so it can be run again later.
 */
export function Welcome({
  onBegun,
  onDone,
  back = null,
  chooseAi = false
}: {
  onBegun: (s: Session) => void
  /** Setup was skipped: the app opens on its start screen. */
  onDone: () => void
  /** The setup conversation he came back from, to carry on with it. */
  back?: string | null
  /** Open on the AI chooser (the AI he chose refused its key). */
  chooseAi?: boolean
}): JSX.Element {
  const { t, i18n } = useTranslation()
  const [state, setState] = useState<SignInState | null>(null)
  const [error, setError] = useState<string | null>(null)
  // The Free plan's Check again: busy while it asks, then says if nothing changed.
  const askSignIn = useCallback(
    (): Promise<boolean> =>
      Promise.resolve(window.lc.invoke('setup:sign-in-check', undefined)).then(
        (s) => {
          if (s) setState(s)
          return !!s
        },
        (e: unknown) => {
          setError(clean(e))
          return false
        }
      ),
    []
  )
  const { checking, checked, check, clear: clearChecked } = useCheck(askSignIn)
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState('')
  const [codeSent, setCodeSent] = useState(false)
  // Which AI teaches: null (not known, or no answer) counts as Claude on his login.
  const [ai, setAi] = useState<AiView | null>(null)
  // The chooser stays open until he goes back or another AI comes into use.
  const [choosing, setChoosing] = useState(chooseAi)
  const language: Language = isLanguage(i18n.language) ? i18n.language : 'en'

  useEffect(() => {
    let live = true
    // An event that arrived first is newer than this look, so it wins.
    void window.lc.invoke('setup:sign-in-check', undefined).then(
      (s) => live && setState((now) => now ?? s ?? { step: 'idle' }),
      () => live && setState((now) => now ?? { step: 'idle' })
    )
    const off = window.lc.on('setup:sign-in', (s) => {
      setState(s)
      clearChecked()
      if (s.step !== 'waiting') setCodeSent(false)
    })
    return () => {
      live = false
      off()
    }
  }, [clearChecked])

  useEffect(() => {
    let live = true
    const load = (): void =>
      void Promise.resolve(window.lc.invoke('ai:get', undefined)).then(
        (v) => live && setAi(v ?? null),
        () => live && setAi(null)
      )
    load()
    const off = window.lc.on('turn:update', (u) => {
      if (u.kind === 'ai') load()
    })
    return () => {
      live = false
      off()
    }
  }, [])

  // The chooser's own view: once another AI is in use, the card says so.
  const chosen = useCallback((v: AiView) => setAi(v), [])

  // A change of the AI in use (chosen here or anywhere else) closes the chooser; the first answer
  // about which AI teaches is not a change.
  const active = ai?.active ?? null
  const lastActive = useRef(active)
  useEffect(() => {
    const was = lastActive.current
    lastActive.current = active
    if (was && active && was !== active) setChoosing(false)
  }, [active])

  const view = viewOf(state)
  const other = !onClaudeLogin(ai)
  const step = choosing ? 'choosing' : other ? 'using' : view
  // The steps where nothing can teach yet and the sign-in stands still.
  const stuck = !other && (choosing || view === 'idle' || view === 'free-plan' || view === 'failed')

  const run = async (work: () => Promise<void>): Promise<void> => {
    setError(null)
    setBusy(true)
    try {
      await work()
    } catch (e) {
      setError(clean(e))
    } finally {
      setBusy(false)
    }
  }
  const signIn = (): void => {
    setCodeSent(false)
    void run(() => window.lc.invoke('setup:sign-in-start', undefined))
  }
  const checkAgain = (): void => {
    setError(null)
    check()
  }
  // No AI can teach yet: he can still go in and look around, and run setup later.
  const skip = (): void => void run(() => window.lc.invoke('setup:skip', undefined).then(onDone))
  const begin = (): void =>
    void run(async () =>
      // He asked to go on: a turn that failed runs again, in the conversation he came from.
      onBegun(
        await window.lc.invoke(
          'setup:begin',
          back ? { sessionId: back, retry: true } : { retry: true }
        )
      )
    )
  const open = (which: 'sign-in' | 'plans'): void =>
    void window.lc.invoke('setup:open', { which }).catch(() => undefined)
  const sendCode = (e: FormEvent): void => {
    e.preventDefault()
    const c = code.trim()
    if (!c) return
    void run(async () => {
      await window.lc.invoke('setup:sign-in-code', { code: c })
      setCode('')
      setCodeSent(true)
    })
  }
  const backToClaude = (): void =>
    void run(async () => {
      setAi(await window.lc.invoke('ai:choose', { provider: 'claude-sub' }))
      setChoosing(false)
    })
  const pickLanguage = (lng: Language): void =>
    void chooseLanguage(i18n, lng).catch((e: unknown) => setError(clean(e)))

  // Under the steps where the sign-in stands still: the way to another AI.
  const otherAi = (
    <div className="setup-other">
      <button className="setup-link" onClick={() => setChoosing(true)}>
        {t('setup.welcome.other_ai')}
      </button>
      <p className="setup-note">{t('setup.welcome.other_ai_note')}</p>
    </div>
  )

  const card = ((): JSX.Element => {
    if (choosing)
      return (
        <>
          <AiChooser exclude={NOT_LOGIN} onView={chosen} />
          <button className="setup-link" onClick={() => setChoosing(false)}>
            {other ? t('common.back') : t('setup.welcome.back_to_sign_in')}
          </button>
        </>
      )
    if (ai && other)
      return (
        <>
          <p className="setup-lead">
            {t('setup.welcome.using', {
              provider: providerShort(ai.active, t)
            })}
          </p>
          <p className="setup-note">{t('setup.welcome.using_note')}</p>
          <button className="btn btn-ink setup-action" onClick={begin} disabled={busy}>
            {t('setup.welcome.continue')}
          </button>
          <div className="setup-actions">
            <button className="setup-link" onClick={() => setChoosing(true)} disabled={busy}>
              {t('setup.conversation.change_ai')}
            </button>
            <button className="setup-link" onClick={backToClaude} disabled={busy}>
              {t('setup.welcome.use_claude')}
            </button>
          </div>
        </>
      )
    switch (view) {
      case 'checking':
        return <p className="setup-note">{t('setup.welcome.checking')}</p>
      case 'idle':
        return (
          <>
            <button className="btn btn-ink setup-action" onClick={signIn} disabled={busy}>
              {t('setup.welcome.sign_in')}
            </button>
            <p className="setup-note">{t('setup.welcome.sign_in_note')}</p>
            {otherAi}
          </>
        )
      case 'waiting':
        return (
          <>
            <p className="setup-lead">{t('setup.welcome.waiting')}</p>
            <p className="setup-note">{t('setup.welcome.waiting_note')}</p>
            <button
              className="btn btn-quiet"
              onClick={() => void run(() => window.lc.invoke('setup:sign-in-cancel', undefined))}
            >
              {t('common.cancel')}
            </button>
            <div className="setup-fallback">
              {state?.step === 'waiting' && state.url && (
                <button className="setup-link" onClick={() => open('sign-in')}>
                  {t('setup.welcome.open_address')}
                </button>
              )}
              <form className="setup-code" onSubmit={sendCode}>
                <label htmlFor="setup-code">{t('setup.welcome.code_label')}</label>
                <div className="setup-code-row">
                  <input
                    id="setup-code"
                    className="setup-code-input"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button className="btn btn-quiet" type="submit" disabled={busy || !code.trim()}>
                    {t('setup.welcome.code_send')}
                  </button>
                </div>
                {codeSent && (
                  <p className="setup-note" role="status">
                    {t('setup.welcome.code_sent')}
                  </p>
                )}
              </form>
            </div>
          </>
        )
      case 'signed-in':
        return (
          <>
            <p className="setup-lead">
              {state?.step === 'signed-in' && state.email
                ? t('setup.welcome.signed_in', { email: state.email })
                : t('setup.welcome.signed_in_no_email')}
            </p>
            <p className="setup-note">{t('setup.welcome.signed_in_note')}</p>
            <button className="btn btn-ink setup-action" onClick={begin} disabled={busy}>
              {t('setup.welcome.continue')}
            </button>
          </>
        )
      case 'free-plan':
        return (
          <>
            <p className="setup-lead setup-stop">{t('setup.welcome.free_plan')}</p>
            <div className="setup-actions">
              <CheckAgain
                className="btn btn-ink setup-action"
                checking={checking}
                onCheck={checkAgain}
              />
              <button className="setup-link" onClick={() => open('plans')}>
                {t('setup.welcome.plans')}
              </button>
            </div>
            {checked && (
              <p className="setup-note" role="status">
                {t('setup.welcome.still_free_plan')}
              </p>
            )}
            {otherAi}
          </>
        )
      case 'failed':
        return (
          <>
            <p className="setup-lead setup-stop" role="alert">
              {state?.step === 'failed' && state.reason === 'timed-out'
                ? t('setup.welcome.failed_timed_out')
                : t('setup.welcome.failed_exited')}
            </p>
            <button className="btn btn-ink setup-action" onClick={signIn} disabled={busy}>
              {t('setup.welcome.try_again')}
            </button>
            {otherAi}
          </>
        )
    }
  })()

  return (
    <div className="setup-welcome" data-step={step}>
      {stuck && (
        <button className="setup-link setup-skip" onClick={skip} disabled={busy}>
          {t('setup.welcome.look_around')}
        </button>
      )}
      <header className="setup-id">
        <AppMark size={72} />
        <h1 className="setup-name">{t('setup.welcome.name')}</h1>
        <div
          className="text-size language-choice setup-languages"
          role="radiogroup"
          aria-label={t('setup.welcome.language')}
        >
          {LANGUAGES.map((l) => (
            <label key={l.id} className="text-size-option" data-selected={language === l.id}>
              <input
                type="radio"
                name="setup-language"
                aria-label={l.label}
                checked={language === l.id}
                onChange={() => pickLanguage(l.id)}
              />
              {l.label}
            </label>
          ))}
        </div>
      </header>
      <section
        className="setup-card"
        aria-live="polite"
        aria-busy={step === 'checking' || undefined}
      >
        {/* The key replays the card's short fade each time the step changes. */}
        <div key={step} className="setup-step">
          {card}
        </div>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
      </section>
    </div>
  )
}
