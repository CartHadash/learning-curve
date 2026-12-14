import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from '../../../shared/i18n'
import type { Res } from '../../../shared/ipc'
import { clean } from '../subjects/errors'
import { SettingRow, Switch } from '../settings/SettingRow'

type State = Res<'brief:get'>

/** "Sent today at 07:31." when the last brief went out today, else null. */
function sentToday(at: string | null | undefined, t: TFunction): string | null {
  if (!at) return null
  const d = new Date(at)
  if (Number.isNaN(d.getTime()) || d.toDateString() !== new Date().toDateString()) return null
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return t('library.brief.sent_today', { time: hm })
}

/** The daily brief in Settings: on or off, when, and where it goes, one row each. */
export function BriefSettings(): JSX.Element | null {
  const { t } = useTranslation()
  const [s, setS] = useState<State | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void window.lc.invoke('brief:get', undefined).then(
      (x) => setS(x && typeof x.on === 'boolean' ? x : null),
      () => setS(null)
    )
  }, [])
  if (!s) return null

  const change = (p: Partial<Pick<State, 'on' | 'time' | 'mac' | 'telegram'>>): void => {
    setBusy(true)
    setNote(null)
    void window.lc
      .invoke('brief:set', p)
      .then(
        (x) => setS(x),
        (e: unknown) => setNote(clean(e))
      )
      .finally(() => setBusy(false))
  }

  const sendNow = (): void => {
    setBusy(true)
    setNote(null)
    void window.lc
      .invoke('brief:send-now', undefined)
      .then(
        (r) =>
          setNote(
            r.sent.length
              ? t(
                  r.sent.length > 1
                    ? 'library.brief.sent_both'
                    : r.sent[0] === 'mac'
                      ? 'library.brief.sent_mac'
                      : 'library.brief.sent_telegram'
                )
              : (r.skipped ?? t('library.brief.nothing_sent'))
          ),
        (e: unknown) => setNote(clean(e))
      )
      .finally(() => setBusy(false))
  }
  const sent = note ?? sentToday(s.lastSentAt, t)

  return (
    <>
      <div className="setting-rows">
        <SettingRow title={t('settings.sections.brief')} description={t('settings.brief.on_text')}>
          {(id) => (
            <Switch
              checked={s.on}
              disabled={busy}
              labelledBy={id}
              onChange={(on) => change({ on })}
            />
          )}
        </SettingRow>
        <SettingRow title={t('settings.brief.time')} description={t('settings.brief.time_text')}>
          {() => (
            <input
              type="time"
              aria-label={t('library.brief.time')}
              value={s.time}
              disabled={busy}
              onChange={(e) => e.target.value && change({ time: e.target.value })}
            />
          )}
        </SettingRow>
        <SettingRow title={t('settings.brief.mac')} description={t('settings.brief.mac_text')}>
          {(id) => (
            <Switch
              checked={s.mac}
              disabled={busy}
              labelledBy={id}
              onChange={(mac) => change({ mac })}
            />
          )}
        </SettingRow>
        <SettingRow
          title={t('settings.brief.telegram')}
          description={
            s.telegramLinked
              ? t('settings.brief.telegram_text')
              : t('settings.brief.telegram_unlinked')
          }
        >
          {(id) => (
            <Switch
              checked={s.telegram}
              disabled={busy}
              labelledBy={id}
              onChange={(telegram) => change({ telegram })}
            />
          )}
        </SettingRow>
        <SettingRow title={t('settings.brief.try')} description={t('settings.brief.try_text')}>
          {() => (
            <button className="btn btn-quiet btn-small" disabled={busy} onClick={sendNow}>
              {t('library.brief.send_now')}
            </button>
          )}
        </SettingRow>
      </div>
      {sent && <p className="setting-note muted">{sent}</p>}
    </>
  )
}
