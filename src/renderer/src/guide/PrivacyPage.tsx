import { useContext, useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { Res } from '../../../shared/ipc'
import type { TFunction } from '../../../shared/i18n'
import { AI_USES, privacyRoute, type PrivacyRoute } from '../../../core/app/privacy'
import { AiContext } from '../ai/AiContext'
import { providerShort } from '../ai/names'
import { clean } from '../subjects/errors'

type Info = Res<'app:privacy-info'>

/**
 * Settings › Guide › Your data and privacy: where his data lives, what each AI job sends and
 * where the provider in use sends it, and the only other places anything goes. The words are
 * checked against the code (guide and flashcards plan, Task 8).
 */
export function PrivacyPage(): JSX.Element {
  const { t } = useTranslation()
  const view = useContext(AiContext)
  const active = view?.active ?? 'claude-sub'
  const [info, setInfo] = useState<Info | null>(null)
  const [unread, setUnread] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    void window.lc.invoke('app:privacy-info', undefined).then(
      (d) => {
        if (!live) return
        if (d && typeof d.dataDir === 'string') setInfo(d)
        else setUnread(true)
      },
      () => live && setUnread(true)
    )
    return () => {
      live = false
    }
  }, [])

  const show = (): void => {
    setFailed(null)
    window.lc.invoke('app:show-data', undefined).catch((e: unknown) => setFailed(clean(e)))
  }

  const where = privacyRoute(active, view?.providers[active])
  // The short name reads mid-sentence; a "local" model at another address isn't on this Mac.
  const name =
    active === 'local' && where.kind === 'service'
      ? t('guide.privacy.ai.local_elsewhere')
      : providerShort(active, t)
  const route = routeLines(where, name, info, t)

  return (
    <div className="guide-page">
      <section className="guide-part">
        <h2>{t('guide.privacy.where.title')}</h2>
        <p>{t('guide.privacy.where.body')}</p>
        {info ? (
          <div className="privacy-folder">
            <code className="privacy-path">{info.dataDir}</code>
            <button type="button" className="btn btn-small" onClick={show}>
              {t('guide.privacy.where.show')}
            </button>
          </div>
        ) : (
          unread && <p className="privacy-note">{t('guide.privacy.where.unread')}</p>
        )}
        {failed && (
          <p role="alert" className="error-text privacy-error">
            {failed}
          </p>
        )}
        <p>{t('guide.privacy.where.outside')}</p>
      </section>

      <section className="guide-part">
        <h2>{t('guide.privacy.ai.title')}</h2>
        <p>{t('guide.privacy.ai.intro', { provider: name })}</p>
        <ul className="privacy-uses">
          {AI_USES.map((use) => (
            <li key={use}>{t(`guide.privacy.ai.uses.${use}`)}</li>
          ))}
        </ul>
        <p>{route}</p>
        <p>{t('guide.privacy.ai.cards')}</p>
        <p>{t('guide.privacy.ai.terms')}</p>
      </section>

      {(['keys', 'telegram', 'toddle', 'nothing'] as const).map((part) => (
        <section key={part} className="guide-part">
          <h2>{t(`guide.privacy.${part}.title`)}</h2>
          <p>{t(`guide.privacy.${part}.body`)}</p>
        </section>
      ))}
    </div>
  )
}

/** Where the AI's input goes, with the folder sentence only when the folder is known. */
function routeLines(route: PrivacyRoute, name: string, info: Info | null, t: TFunction): string {
  switch (route.kind) {
    case 'claude-login':
    case 'claude-key': {
      const lead =
        route.kind === 'claude-login'
          ? t('guide.privacy.ai.route.claude_login')
          : t('guide.privacy.ai.route.claude_key')
      return info
        ? `${lead} ${t('guide.privacy.ai.route.claude_dir', { dir: info.claudeDir })}`
        : lead
    }
    case 'codex': {
      const lead = t('guide.privacy.ai.route.codex')
      return info
        ? `${lead} ${t('guide.privacy.ai.route.codex_dir', { dir: info.codexDir })}`
        : lead
    }
    case 'this-mac':
      return t('guide.privacy.ai.route.this_mac', { host: route.host })
    case 'service':
      return route.host
        ? t('guide.privacy.ai.route.service', { name, host: route.host })
        : t('guide.privacy.ai.route.service_nohost', { name })
  }
}
