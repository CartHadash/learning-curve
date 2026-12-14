import { useCallback, useEffect, useState, type JSX } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import type { Res } from '../../../shared/ipc'
import { clean } from '../subjects/errors'

/** Linking his own Telegram bot, so photos he sends it land in the inbox. */
export function TelegramCard(): JSX.Element | null {
  const { t } = useTranslation()
  const [s, setS] = useState<Res<'telegram:status'> | null>(null)
  const [token, setToken] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    void window.lc.invoke('telegram:status', undefined).then(setS, () => setS(null))
  }, [])
  useEffect(() => {
    load()
    return window.lc.on('turn:update', (u) => {
      if (u.kind === 'inbox') load()
    })
  }, [load])

  const run = (p: Promise<unknown>, after?: () => void): void => {
    setBusy(true)
    setError(null)
    void p
      .then(
        () => {
          after?.()
          load()
        },
        (e: unknown) => setError(clean(e))
      )
      .finally(() => setBusy(false))
  }

  if (!s) return null
  const bot = s.botName ? `@${s.botName}` : t('library.telegram.your_bot')

  return (
    <section className="inbox-icloud telegram-card">
      {!s.hasToken ? (
        <>
          <p>
            <Trans
              i18nKey="library.telegram.intro"
              components={{ b: <strong />, code: <code /> }}
            />
          </p>
          <div className="telegram-token">
            <label className="field">
              <span>{t('library.telegram.token')}</span>
              <input
                type="password"
                autoComplete="off"
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
            </label>
            <button
              className="btn btn-primary"
              disabled={busy || !token.trim()}
              onClick={() =>
                run(window.lc.invoke('telegram:set-token', { token: token.trim() }), () =>
                  setToken('')
                )
              }
            >
              {t('library.telegram.save_token')}
            </button>
          </div>
        </>
      ) : !s.linked ? (
        s.candidate ? (
          <>
            <p>{t('library.telegram.candidate', { name: s.candidate.name, bot })}</p>
            <div className="inbox-actions">
              <button
                className="btn btn-primary"
                disabled={busy}
                onClick={() =>
                  run(window.lc.invoke('telegram:link', { chatId: s.candidate!.chatId }))
                }
              >
                {t('library.telegram.link', { name: s.candidate.name })}
              </button>
              <button
                className="btn btn-quiet"
                onClick={() => run(window.lc.invoke('telegram:unlink', undefined))}
              >
                {t('library.telegram.another_bot')}
              </button>
            </div>
          </>
        ) : (
          <>
            <p>
              <Trans
                i18nKey="library.telegram.send_start"
                values={{ bot }}
                components={{ code: <code /> }}
              />
            </p>
            <button
              className="btn btn-quiet"
              onClick={() => run(window.lc.invoke('telegram:unlink', undefined))}
            >
              {t('library.telegram.another_bot')}
            </button>
          </>
        )
      ) : (
        <>
          <p>
            {s.chatName
              ? t('library.telegram.linked', { chat: s.chatName, bot })
              : t('library.telegram.linked_your_chat', { bot })}
          </p>
          <button
            className="btn btn-quiet"
            onClick={() => run(window.lc.invoke('telegram:unlink', undefined))}
          >
            {t('library.telegram.unlink')}
          </button>
        </>
      )}
      {(error ?? s.error) && (
        <p className="error-text" role="alert">
          {error ?? t('library.telegram.error', { error: s.error })}
        </p>
      )}
    </section>
  )
}
