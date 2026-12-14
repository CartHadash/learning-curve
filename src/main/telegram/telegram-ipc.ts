/**
 * IPC for linking his Telegram bot. The token comes in once, is checked with Telegram, and is
 * stored encrypted; it never goes back to the window.
 */
import { ipcMain } from 'electron'
import type { Channel, Req, Res } from '../../shared/ipc'
import type { TelegramIntake } from './telegram-intake'
import { TelegramClient } from './telegram-client'
import { tMain } from '../language/i18n'

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

const TOKEN_SHAPE = /^\d{5,}:[A-Za-z0-9_-]{20,}$/

export function registerTelegramHandlers(deps: {
  intake: TelegramIntake
  hasToken: () => boolean
  /** A stored token this Mac can't decrypt (Keychain changed): a message for him, or null. */
  tokenProblem: () => string | null
  saveToken: (token: string) => void
  clearToken: () => void
  settings: { get(key: string): string | null; set(key: string, value: string | null): void }
}): void {
  const { intake, settings } = deps
  handle('telegram:status', () => {
    const problem = deps.tokenProblem()
    const st = intake.status()
    return {
      hasToken: deps.hasToken(),
      botName: settings.get('tg_bot'),
      ...st,
      error: problem ?? st.error
    }
  })
  handle('telegram:set-token', async (p) => {
    const token = typeof p?.token === 'string' ? p.token.trim() : ''
    if (!TOKEN_SHAPE.test(token)) throw new Error(tMain('main.brief.telegram.bad_token'))
    let me: { username?: string }
    try {
      me = await new TelegramClient(token).getMe()
    } catch (e) {
      throw new Error(
        tMain('main.brief.telegram.token_refused', {
          error: e instanceof Error ? e.message : String(e)
        }),
        { cause: e }
      )
    }
    deps.saveToken(token)
    settings.set('tg_bot', me.username ?? null)
  })
  handle('telegram:link', (p) => {
    if (typeof p?.chatId !== 'number') throw new Error(tMain('main.brief.telegram.choose_chat'))
    return intake.link(p.chatId)
  })
  handle('telegram:unlink', () => {
    intake.stop()
    intake.unlink()
    deps.clearToken()
    settings.set('tg_bot', null)
    intake.start()
  })
}
