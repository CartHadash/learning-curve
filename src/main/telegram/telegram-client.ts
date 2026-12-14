/**
 * A thin client for the parts of the Telegram Bot API the inbox uses. The token is part of every
 * URL, so every error is scrubbed of it before it leaves this file.
 */
import { tMain } from '../language/i18n'

const API = 'https://api.telegram.org'

/** Telegram answered, and said no (with its error code). */
export class TgApiError extends Error {
  constructor(
    public readonly code: number,
    message: string
  ) {
    super(message)
    this.name = 'TgApiError'
  }
}

type FetchLike = (
  url: string,
  init?: { signal?: AbortSignal }
) => Promise<{
  ok: boolean
  status: number
  json(): Promise<unknown>
  arrayBuffer(): Promise<ArrayBuffer>
}>

export class TelegramClient {
  private aborter = new AbortController()

  constructor(
    private readonly token: string,
    private readonly fetchImpl: FetchLike = fetch as unknown as FetchLike
  ) {}

  /** Stops a long poll that is waiting. */
  abort(): void {
    this.aborter.abort()
    this.aborter = new AbortController()
  }

  private scrub(e: unknown): Error {
    const message = (e instanceof Error ? e.message : String(e)).split(this.token).join('[token]')
    if (e instanceof TgApiError) return new TgApiError(e.code, message)
    const out = new Error(message)
    if (e instanceof Error) out.name = e.name
    return out
  }

  private async call<T>(method: string, params: Record<string, string | number> = {}): Promise<T> {
    const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))
    try {
      const r = await this.fetchImpl(`${API}/bot${this.token}/${method}?${qs}`, {
        signal: this.aborter.signal
      })
      const body = (await r.json()) as {
        ok?: boolean
        result?: T
        description?: string
        error_code?: number
      }
      if (!body.ok)
        throw new TgApiError(
          body.error_code ?? r.status,
          body.description ?? tMain('main.brief.telegram.said_status', { status: r.status })
        )
      return body.result as T
    } catch (e) {
      throw this.scrub(e)
    }
  }

  getMe(): Promise<{ username?: string; first_name?: string }> {
    return this.call('getMe')
  }

  getUpdates(offset: number | null, timeoutS: number): Promise<unknown[]> {
    return this.call('getUpdates', {
      ...(offset === null ? {} : { offset }),
      timeout: timeoutS,
      allowed_updates: '["message"]'
    })
  }

  async getFile(fileId: string): Promise<string> {
    const f = await this.call<{ file_path?: string }>('getFile', { file_id: fileId })
    if (!f.file_path) throw new Error(tMain('main.brief.telegram.no_copy'))
    return f.file_path
  }

  async download(filePath: string): Promise<Uint8Array> {
    try {
      const r = await this.fetchImpl(`${API}/file/bot${this.token}/${filePath}`, {
        signal: this.aborter.signal
      })
      if (!r.ok)
        throw new TgApiError(
          r.status,
          tMain('main.brief.telegram.download_failed', { status: r.status })
        )
      return new Uint8Array(await r.arrayBuffer())
    } catch (e) {
      throw this.scrub(e)
    }
  }

  async send(chatId: number, text: string): Promise<void> {
    await this.call('sendMessage', { chat_id: chatId, text })
  }
}
