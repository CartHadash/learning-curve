import { useCallback, useEffect, useId, useState, type JSX, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { AiView, ProviderId, TierField } from '../../../core/ai/providers'
import type { ChatGptState } from '../../../core/ai/codex-events'
import type { SignInState } from '../../../core/setup/sign-in-plan'
import type { ClaudeStatus } from '../../../core/types'
import { CLAUDE_INSTALL_COMMAND } from '../../../core/setup/sign-in'
import { SIGN_IN_EVENT } from '../../../shared/ipc'
import type { TFunction } from '../../../shared/i18n'
import { clean } from '../subjects/errors'
import { TierPickers } from './ModelPicker'
import { providerName } from './names'

/** "pro" or "claude_max" as the plan's name: "Pro", "Max". */
const planName = (plan: string): string => {
  const p = plan.trim().replace(/^claude[_-]/i, '')
  return p.charAt(0).toUpperCase() + p.slice(1)
}

const isChatGptState = (v: unknown): v is ChatGptState =>
  typeof v === 'object' &&
  v !== null &&
  ['status', 'waiting', 'failed'].includes((v as { step?: unknown }).step as string)

/** What ChatGPT's card says for a state, and whether it is connected. */
function chatGptLine(s: ChatGptState, t: TFunction): { line: string; connected: boolean } {
  if (s.step === 'waiting') return { line: t('settings.ai.chatgpt.waiting'), connected: false }
  if (s.step === 'failed' && s.reason === 'timed-out')
    return { line: t('settings.ai.chatgpt.timed_out'), connected: false }
  if (s.step === 'failed' && s.reason === 'exited')
    return { line: t('settings.ai.chatgpt.exited'), connected: false }
  // A status, or a cancelled sign-in: what Codex last said about the sign-in.
  switch (s.login) {
    case 'chatgpt':
      return { line: t('settings.ai.sub_connected'), connected: true }
    case 'api-key':
      return { line: t('settings.ai.chatgpt.api_key'), connected: false }
    case 'missing':
      return { line: t('settings.ai.chatgpt.missing'), connected: false }
    case 'signed-out':
      return { line: t('settings.ai.chatgpt.signed_out'), connected: false }
  }
}

/**
 * One subscription in Settings › AI model, as a card: its name, whether it is connected, the way
 * to connect it, and "Use this one". Claude's sign-in is the app's own; ChatGPT's is Codex's.
 */
export function SubscriptionCard(props: {
  id: Extract<ProviderId, 'claude-sub' | 'chatgpt-sub'>
  view: AiView
  onView: (v: AiView) => void
  /** The name every "Use this one" on the page shares, so they make one radio group. */
  group: string
  claudeStatus?: boolean
}): JSX.Element {
  const { t } = useTranslation()
  const { id, view, onView, group, claudeStatus } = props
  const uid = useId()
  const nameId = `${uid}-name`
  const textId = `${uid}-use`
  const [error, setError] = useState<string | null>(null)

  const choose = (): void => {
    setError(null)
    window.lc.invoke('ai:choose', { provider: id }).then(onView, (e: unknown) => setError(clean(e)))
  }

  const body =
    id === 'claude-sub' ? (
      <ClaudeConnect claudeStatus={claudeStatus} onError={setError} />
    ) : (
      <ChatGptConnect view={view} onView={onView} onError={setError} />
    )

  return (
    <article className="ai-card ai-sub" aria-labelledby={nameId} data-chosen={view.chosen === id}>
      <div className="ai-card-head">
        <div className="ai-card-title">
          <span className="ai-card-title-line">
            <span id={nameId} className="ai-card-name">
              {providerName(id, t)}
            </span>
            {view.active === id && <span className="ai-in-use">{t('settings.ai.in_use')}</span>}
          </span>
        </div>
        <UseThis
          group={group}
          checked={view.chosen === id}
          labelledBy={`${textId} ${nameId}`}
          textId={textId}
          onChoose={choose}
        />
      </div>
      <div className="ai-card-body ai-sub-body">
        {body}
        {error && (
          <p className="error-text ai-alert" role="alert">
            {error}
          </p>
        )}
      </div>
    </article>
  )
}

/** "Use this one": a card's radio in the page's one group. */
export function UseThis(props: {
  group: string
  checked: boolean
  labelledBy: string
  textId: string
  onChoose: () => void
}): JSX.Element {
  const { t } = useTranslation()
  return (
    <label className="ai-use">
      <input
        type="radio"
        name={props.group}
        checked={props.checked}
        aria-labelledby={props.labelledBy}
        onChange={props.onChoose}
      />
      <span id={props.textId}>{t('settings.ai.use_this')}</span>
    </label>
  )
}

/**
 * "Check again" with something to show for it: busy while it asks, then `checked` until the state
 * changes some other way, so a check that finds nothing new still says so.
 */
function useCheck(ask: () => Promise<boolean>): {
  checking: boolean
  checked: boolean
  check: () => void
  clear: () => void
} {
  const [checking, setChecking] = useState(false)
  const [checked, setChecked] = useState(false)
  const check = (): void => {
    setChecking(true)
    setChecked(false)
    void ask()
      .then((answered) => setChecked(answered))
      .finally(() => setChecking(false))
  }
  const clear = useCallback(() => setChecked(false), [])
  return { checking, checked, check, clear }
}

/** The "Check again" button, which reads "Checking…" while it asks. */
function CheckAgain(props: { checking: boolean; onCheck: () => void }): JSX.Element {
  const { t } = useTranslation()
  return (
    <button className="btn btn-quiet" onClick={props.onCheck} disabled={props.checking}>
      {props.checking ? t('settings.ai.checking') : t('settings.ai.check_again')}
    </button>
  )
}

/** A card's status line and its buttons; `after` is what the last check found, read out too. */
function Lines(props: {
  line: ReactNode
  actions?: ReactNode
  note?: string
  after?: string | null
  busy?: boolean
}): JSX.Element {
  return (
    <>
      <div role="status" className="ai-sub-line" aria-busy={props.busy || undefined}>
        {props.line}
        {props.after && <p className="ai-check-note">{props.after}</p>}
      </div>
      {props.actions && <div className="ai-actions">{props.actions}</div>}
      {props.note && <p className="ai-card-note">{props.note}</p>}
    </>
  )
}

function ClaudeConnect(props: {
  claudeStatus?: boolean
  onError: (e: string | null) => void
}): JSX.Element | null {
  const { t } = useTranslation()
  const { claudeStatus, onError } = props
  const [status, setStatus] = useState<ClaudeStatus | null>(null)
  const [waiting, setWaiting] = useState(false)

  const ask = useCallback(
    (): Promise<boolean> =>
      Promise.resolve(window.lc.invoke('claude:status', undefined)).then(
        (r) => {
          setStatus(r?.status ?? null)
          return !!r?.status
        },
        () => {
          setStatus(null)
          return false
        }
      ),
    []
  )
  const { checking, checked, check, clear } = useCheck(ask)
  const load = useCallback((): void => {
    clear()
    void ask()
  }, [ask, clear])

  useEffect(() => {
    if (!claudeStatus) return
    load()
    const offTurn = window.lc.on('turn:update', (u) => {
      if (u.kind === 'claude') load()
    })
    const offSignIn = window.lc.on(SIGN_IN_EVENT, (s: SignInState) => {
      setWaiting(s.step === 'waiting')
      if (s.step !== 'waiting') load()
    })
    return () => {
      offTurn()
      offSignIn()
    }
  }, [claudeStatus, load])

  if (!claudeStatus) return null

  const connected = !!status && status.installed && status.loggedIn
  const missing = !!status && !status.installed
  const version = status?.version ? (
    <p>{t('settings.ai.claude_version', { version: status.version })}</p>
  ) : null
  const line = waiting ? (
    <p>{t('setup.welcome.waiting')}</p>
  ) : !status ? null : missing ? (
    <>
      <p>{t('settings.ai.claude_missing')}</p>
      <code className="ai-install-command">{CLAUDE_INSTALL_COMMAND}</code>
    </>
  ) : connected ? (
    <>
      <p className="ai-sub-ok">
        {status.plan?.trim()
          ? t('settings.ai.sub_connected_plan', { plan: planName(status.plan) })
          : t('settings.ai.sub_connected')}
      </p>
      {version}
    </>
  ) : (
    <>
      <p>
        {t('settings.ai.claude_signed_out')} {t('settings.ai.claude_next')}
      </p>
      {version}
    </>
  )

  const connect = (): void => {
    onError(null)
    window.lc.invoke('setup:sign-in-start', undefined).then(
      () => undefined,
      (e: unknown) => onError(clean(e))
    )
  }

  return (
    <Lines
      line={line}
      actions={
        (status && !connected) || waiting ? (
          <>
            {!waiting && !missing && (
              <button className="btn btn-quiet" onClick={connect}>
                {t('settings.ai.connect')}
              </button>
            )}
            <CheckAgain checking={checking} onCheck={check} />
          </>
        ) : null
      }
      busy={checking}
      after={
        checked && !connected && !waiting
          ? t(missing ? 'settings.ai.still_missing_claude' : 'settings.ai.still_signed_out_claude')
          : null
      }
    />
  )
}

function ChatGptConnect(props: {
  view: AiView
  onView: (v: AiView) => void
  onError: (e: string | null) => void
}): JSX.Element {
  const { t } = useTranslation()
  const { view, onView, onError } = props
  const [state, setState] = useState<ChatGptState | null>(null)
  // The models the sign-in lists, read once it is connected (Codex fetches the list on first use).
  const [models, setModels] = useState<readonly string[]>([])
  const connected = state ? chatGptLine(state, t).connected : false
  useEffect(() => {
    if (!connected) return
    let live = true
    void window.lc.invoke('ai:chatgpt-models', undefined).then(
      (list) => live && setModels(Array.isArray(list) ? list : []),
      () => undefined
    )
    return () => {
      live = false
    }
  }, [connected])

  const ask = useCallback(
    (): Promise<boolean> =>
      Promise.resolve(window.lc.invoke('chatgpt:status', undefined)).then(
        (s) => {
          setState(isChatGptState(s) ? s : null)
          return isChatGptState(s)
        },
        (e: unknown) => {
          onError(clean(e))
          return false
        }
      ),
    [onError]
  )
  const { checking, checked, check, clear } = useCheck(ask)
  const load = useCallback((): void => {
    clear()
    void ask()
  }, [ask, clear])

  useEffect(() => {
    load()
    // Each step of a sign-in arrives with its state; a failure's reason is only in that push.
    return window.lc.on('turn:update', (u) => {
      if (u.kind !== 'chatgpt') return
      clear()
      if (isChatGptState(u.data)) setState(u.data)
      else load()
    })
  }, [load, clear])

  const send = (channel: 'chatgpt:connect' | 'chatgpt:cancel' | 'chatgpt:open'): void => {
    onError(null)
    window.lc.invoke(channel, undefined).then(
      () => undefined,
      (e: unknown) => onError(clean(e))
    )
  }

  const shown = state ? chatGptLine(state, t) : null
  const actions =
    state?.step === 'waiting' ? (
      <>
        {state.hasUrl && (
          <button className="btn btn-quiet" onClick={() => send('chatgpt:open')}>
            {t('settings.ai.chatgpt.open_page')}
          </button>
        )}
        <button className="btn btn-quiet" onClick={() => send('chatgpt:cancel')}>
          {t('common.cancel')}
        </button>
      </>
    ) : state && !shown?.connected ? (
      <>
        <button className="btn btn-quiet" onClick={() => send('chatgpt:connect')}>
          {t('settings.ai.connect')}
        </button>
        <CheckAgain checking={checking} onCheck={check} />
      </>
    ) : null
  // What a check that found it still not connected says, with what to do next.
  const still =
    checked && state && state.step !== 'waiting' && !shown?.connected
      ? state.login === 'missing'
        ? t('settings.ai.still_missing_chatgpt')
        : t('settings.ai.still_signed_out_chatgpt')
      : null

  // Codex lists no models, so each tier is his plan's default or an id he types.
  const commit = (tier: TierField, model: string): Promise<boolean> => {
    onError(null)
    return window.lc.invoke('ai:set', { provider: 'chatgpt-sub', models: { [tier]: model } }).then(
      (v) => {
        onView(v)
        return true
      },
      (e: unknown) => {
        onError(clean(e))
        return false
      }
    )
  }

  return (
    <>
      <Lines
        line={shown && <p className={shown.connected ? 'ai-sub-ok' : undefined}>{shown.line}</p>}
        actions={actions}
        note={t('settings.ai.chatgpt.note')}
        busy={checking}
        after={still}
      />
      {shown?.connected && (
        <div className="ai-sub-models">
          <p className="ai-card-note">{t('settings.ai.chatgpt_models')}</p>
          <div className="setting-rows ai-form">
            <TierPickers
              id="chatgpt-sub"
              pv={view.providers['chatgpt-sub']}
              models={models}
              onCommit={commit}
            />
          </div>
        </div>
      )}
    </>
  )
}
