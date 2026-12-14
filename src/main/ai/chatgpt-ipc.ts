/** The `chatgpt:*` channels behind ChatGPT's Connect in Settings › AI model. */
import { ipcMain } from 'electron'
import type { Channel, Req, Res } from '../../shared/ipc'
import type { ChatGptConnect } from './chatgpt-connect'

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

/** Only OpenAI's own sign-in page, on the default port, with nothing before the host. */
export function isSignInPage(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.host === 'auth.openai.com' && !u.username && !u.password
  } catch {
    return false
  }
}

export function registerChatGptHandlers(d: {
  connect: ChatGptConnect
  /** Opens a web page in his browser. */
  open: (url: string) => Promise<void>
}): void {
  handle('chatgpt:status', () => d.connect.check())
  handle('chatgpt:connect', () => d.connect.start())
  handle('chatgpt:cancel', () => d.connect.cancel())
  handle('chatgpt:open', async () => {
    const url = d.connect.address()
    if (url && isSignInPage(url)) await d.open(url)
  })
}
