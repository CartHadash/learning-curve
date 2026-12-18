/**
 * Brings photos and PDFs he sends to his own bot into the inbox (spec §5.6a). While the app is
 * open it long-polls Telegram; on launch it collects what waited (Telegram keeps it about a day).
 * Only his linked chat is ever downloaded from. The saved offset means no update is handled twice.
 */
import type { FilePipeline } from '../pipeline/file-pipeline'
import type { InboxRepo } from '../db/inbox-repo'
import { groupNew } from '../../core/inbox/group'
import { parseUpdates, type TgMedia } from '../../core/telegram/updates'
import { TgApiError } from './telegram-client'
import { tMain } from '../language/i18n'

export const TELEGRAM_FOLDER = 'telegram'
const POLL_TIMEOUT_S = 50
const MAX_BACKOFF_MS = 60_000
/** Between polls while a chat waits to be linked (Telegram answers those at once). */
const UNLINKED_PAUSE_MS = 5_000

export interface TgClient {
  getUpdates(offset: number | null, timeoutS: number): Promise<unknown[]>
  getFile(fileId: string): Promise<string>
  download(filePath: string): Promise<Uint8Array>
  send(chatId: number, text: string): Promise<void>
  abort?(): void
}

export interface TelegramStatus {
  linked: boolean
  chatName: string | null
  candidate: { chatId: number; name: string } | null
  error: string | null
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Worth retrying: the network, Telegram being busy or down. Anything else about one file
 * (too big, a format the app can't store, a broken image) will never work. */
function temporary(e: unknown): boolean {
  if (e instanceof TgApiError) return e.code === 429 || e.code >= 500
  if (e instanceof Error && (e.name === 'TypeError' || e.name === 'AbortError')) return true
  return /fetch failed|network|ECONN|ETIMEDOUT|ENOTFOUND|socket|aborted/i.test(message(e))
}

/** A Telegram or network failure in a sentence he can act on. */
export function telegramErrorText(e: unknown): string {
  if (e instanceof TgApiError) {
    if (e.code === 401) return tMain('main.brief.telegram.error_token')
    if (e.code === 409) return tMain('main.brief.telegram.error_other_copy')
    if (e.code === 429) return tMain('main.brief.telegram.error_pause')
    if (e.code >= 500) return tMain('main.brief.telegram.error_trouble')
    return tMain('main.brief.telegram.error_said', {
      message: e.message.replace(/^Bad Request: /, '')
    })
  }
  if (temporary(e)) return tMain('main.brief.telegram.error_unreachable')
  return message(e)
}

/** A long poll that hasn't answered this long after its own timeout is stuck (often after the Mac
 * slept): it is given up and the next one starts. */
const STUCK_MS = 15_000

export class TelegramIntake {
  private candidate: { chatId: number; name: string } | null = null
  private error: string | null = null
  /** Bumped by stop() and unlink(): a loop or round from an older generation does nothing more. */
  private gen = 0
  /** The last round left updates unread (no chat linked yet): Telegram will answer the next poll
   * at once, so the loop pauses instead of asking again and again. */
  private heldUnread = false

  constructor(
    private readonly deps: {
      inbox: InboxRepo
      settings: { get(key: string): string | null; set(key: string, value: string | null): void }
      /** The client for the saved token, or null when there is none. */
      client: () => TgClient | null
      savePhoto: (name: string, bytes: Uint8Array) => Promise<string>
      /** Saves a PDF under the name it was sent with (made safe, unique in its folder). */
      savePdf: (name: string | null, bytes: Uint8Array) => string
      guessSubject: (text: string) => string | null
      emit: () => void
      sleep?: (ms: number) => Promise<void>
      /** The file pipeline, once it exists: an inbox PDF or photo is prepared as soon as it arrives. */
      pipeline?: () => Pick<FilePipeline, 'add' | 'set'> | null
    }
  ) {}

  private chatId(): number | null {
    const v = this.deps.settings.get('tg_chat')
    // Group chats have negative ids: one linked before private chats became the rule counts as
    // unlinked, so he links his own chat again.
    return v && Number(v) > 0 ? Number(v) : null
  }

  status(): TelegramStatus {
    return {
      linked: this.chatId() !== null,
      chatName: this.deps.settings.get('tg_chat_name'),
      candidate: this.candidate,
      error: this.error
    }
  }

  /** Accepts the chat that sent /start. */
  async link(chatId: number): Promise<void> {
    const c = this.candidate
    if (!c) throw new Error(tMain('main.brief.telegram.send_start_first'))
    if (c.chatId !== chatId) throw new Error(tMain('main.brief.telegram.chat_changed'))
    this.deps.settings.set('tg_chat', String(c.chatId))
    this.deps.settings.set('tg_chat_name', c.name)
    this.candidate = null
    this.deps.emit()
    await this.deps
      .client()
      ?.send(c.chatId, tMain('main.brief.telegram.linked'))
      .catch(() => undefined)
  }

  unlink(): void {
    this.gen++
    for (const k of ['tg_chat', 'tg_chat_name', 'tg_offset']) this.deps.settings.set(k, null)
    this.candidate = null
    this.error = null
    this.deps.emit()
  }

  /** One round of getUpdates; returns how many files reached the inbox. Never throws. */
  async pollOnce(timeoutS = 0): Promise<number> {
    const client = this.deps.client()
    if (!client) return 0
    const { settings } = this.deps
    const myGen = this.gen
    const current = (): boolean => this.gen === myGen
    const offsetText = settings.get('tg_offset')
    let offset = offsetText ? Number(offsetText) : null
    try {
      let timer: ReturnType<typeof setTimeout> | undefined
      const updates = await Promise.race([
        client.getUpdates(offset, timeoutS),
        new Promise<null>((r) => {
          timer = setTimeout(() => r(null), timeoutS * 1000 + STUCK_MS)
        })
      ]).finally(() => clearTimeout(timer))
      if (updates === null) {
        client.abort?.()
        return 0
      }
      if (!current()) return 0
      const linked = this.chatId()
      this.heldUnread = linked === null && updates.length > 0
      const r = parseUpdates(updates, linked, tMain)
      if (linked === null && r.starts.length) {
        this.candidate = r.starts[r.starts.length - 1]
        this.deps.emit()
      }
      let added = 0
      for (const m of r.media) {
        offset = m.updateId
        try {
          await this.take(client, m)
          added++
        } catch (e) {
          if (temporary(e)) throw e
          // Telegram or the app can never use this file: say so, and move on to the next.
          const what =
            m.fileName ??
            tMain(
              m.kind === 'pdf' ? 'main.brief.telegram.that_pdf' : 'main.brief.telegram.that_photo'
            )
          await client
            .send(m.chatId, tMain('main.brief.telegram.cant_use', { what, error: message(e) }))
            .catch(() => undefined)
        }
        if (!current()) return added
        offset = m.updateId + 1
        settings.set('tg_offset', String(offset))
      }
      for (const s of r.skipped)
        await client
          .send(s.chatId, tMain('main.brief.telegram.left_out', { reason: s.reason }))
          .catch(() => undefined)
      // Until a chat is linked nothing is marked read: Telegram keeps what he sent (for about a
      // day), so photos sent before linking arrive once he links, and a pending /start is still
      // there after a restart.
      if (r.nextOffset !== null && linked !== null) settings.set('tg_offset', String(r.nextOffset))
      if (added && linked !== null) {
        const photos = r.media.filter((m) => m.kind === 'photo').length
        const pdfs = r.media.length - photos
        const photoText = tMain('main.brief.telegram.photos', { count: photos })
        const pdfText = tMain('main.brief.telegram.pdfs', { count: pdfs })
        const what =
          photos && pdfs
            ? tMain('main.brief.telegram.both', { photos: photoText, pdfs: pdfText })
            : photos
              ? photoText
              : pdfText
        await client
          .send(linked, tMain('main.brief.telegram.got_it', { what }))
          .catch(() => undefined)
        this.deps.emit()
      }
      if (this.error) {
        this.error = null
        this.deps.emit()
      }
      return added
    } catch (e) {
      // Stopped or unlinked meanwhile: this round no longer counts.
      if (!current()) return 0
      // Resume from the update that failed; earlier ones are already in the inbox.
      if (offset !== null) settings.set('tg_offset', String(offset))
      this.error = telegramErrorText(e)
      this.deps.emit()
      return 0
    }
  }

  private async take(client: TgClient, m: TgMedia): Promise<void> {
    const bytes = await client.download(await client.getFile(m.fileId))
    const path =
      m.kind === 'pdf'
        ? this.deps.savePdf(m.fileName, bytes)
        : await this.deps.savePhoto(m.fileName ?? `${m.fileId}.jpg`, bytes)
    const at = m.date * 1000
    const open = this.deps.inbox.openPhotoItems().filter((o) => o.folder === TELEGRAM_FOLDER)
    const [g] = groupNew([{ path, folder: TELEGRAM_FOLDER, at }], open)
    const item = g?.itemId ? this.deps.inbox.get(g.itemId) : null
    const subjectId = this.deps.guessSubject(`${m.caption ?? ''} ${m.fileName ?? ''}`)
    this.deps.inbox.addFiles(
      g?.itemId ?? null,
      {
        folder: TELEGRAM_FOLDER,
        kind: m.kind === 'pdf' ? 'pdf' : 'photos',
        subjectId,
        note: m.caption
      },
      [{ path, upload: m.kind === 'pdf' ? null : path, at }]
    )
    // A caption on a later photo of the same group fills an empty note.
    if (item && !item.note && m.caption) this.deps.inbox.setNote(item.id, m.caption)
    await this.prepare(path, subjectId)
  }

  /**
   * Starts preparing an inbox PDF or photo in the background (a photo's text is read on the
   * device and split into a section). The subject from the caption is given when the job has none
   * yet. A failure here leaves the file in the inbox, where he can still use it by hand.
   */
  private async prepare(path: string, subjectId: string | null): Promise<void> {
    const pipeline = this.deps.pipeline?.()
    if (!pipeline) return
    try {
      const [job] = await pipeline.add([path])
      if (job && !job.subjectId && subjectId) pipeline.set(job.fileId, { subjectId })
    } catch (e) {
      console.error('[telegram] prepare', message(e))
    }
  }

  /** Polls until stopped, backing off after errors. */
  start(): void {
    const myGen = ++this.gen
    const sleep = this.deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))
    void (async () => {
      let backoff = 5_000
      while (this.gen === myGen) {
        if (!this.deps.client()) {
          await sleep(5_000)
          continue
        }
        await this.pollOnce(POLL_TIMEOUT_S)
        if (this.error) {
          await sleep(backoff)
          backoff = Math.min(MAX_BACKOFF_MS, backoff * 2)
        } else {
          backoff = 5_000
          // Waiting for Link, with updates held unread: poll gently.
          if (this.heldUnread) await sleep(UNLINKED_PAUSE_MS)
        }
      }
    })()
  }

  stop(): void {
    this.gen++
    this.deps.client()?.abort?.()
  }
}
