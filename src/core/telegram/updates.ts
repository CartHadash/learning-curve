/**
 * Reads Telegram Bot API updates (from getUpdates) into what the inbox needs: the photos and PDFs
 * his linked chat sent, and /start messages from a chat not linked yet. Only private chats count.
 * Messages from any other chat are ignored entirely, so nothing of theirs is ever downloaded. Pure, for tests. The
 * reasons a file was left out are written in the language of `t` (English unless main passes
 * its own).
 */
import { tEn, type TFunction } from '../../shared/i18n'

export interface TgMedia {
  updateId: number
  chatId: number
  kind: 'photo' | 'pdf'
  fileId: string
  fileName: string | null
  caption: string | null
  /** Unix seconds, when he sent it. */
  date: number
}

/** Bots can download files up to 20 MB. */
const MAX_DOWNLOAD = 20 * 1024 * 1024
/** Image types the app can store (as its own photo picker does). */
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)

const chatName = (chat: Obj, t: TFunction): string =>
  [str(chat.first_name), str(chat.last_name)].filter(Boolean).join(' ') ||
  str(chat.username) ||
  str(chat.title) ||
  t('main.brief.updates.unnamed_chat')

export function parseUpdates(
  updates: unknown[],
  linkedChatId: number | null,
  t: TFunction = tEn
): {
  media: TgMedia[]
  starts: Array<{ chatId: number; name: string }>
  skipped: Array<{ chatId: number; reason: string }>
  nextOffset: number | null
} {
  const media: TgMedia[] = []
  const starts: Array<{ chatId: number; name: string }> = []
  const skipped: Array<{ chatId: number; reason: string }> = []
  let last: number | null = null
  for (const u of updates) {
    if (!isObj(u) || typeof u.update_id !== 'number') continue
    last = Math.max(last ?? u.update_id, u.update_id)
    const m = u.message
    if (!isObj(m) || !isObj(m.chat) || typeof m.chat.id !== 'number') continue
    const chatId = m.chat.id
    // Only a private chat with him: in a group any member could send files into his library
    // (his call, 2026-12-18), so a group can't be linked and a group linked before is ignored.
    if (m.chat.type !== 'private') continue
    if (linkedChatId === null) {
      if (typeof m.text === 'string' && m.text.trim().startsWith('/start'))
        starts.push({ chatId, name: chatName(m.chat, t) })
      continue
    }
    if (chatId !== linkedChatId) continue
    const base = {
      updateId: u.update_id,
      chatId,
      caption: str(m.caption),
      date: typeof m.date === 'number' ? m.date : 0
    }
    if (Array.isArray(m.photo) && m.photo.length) {
      const sizes = m.photo.filter(isObj)
      if (!sizes.length) continue
      const largest = sizes.reduce((a, b) =>
        Number(b.width ?? 0) * Number(b.height ?? 0) > Number(a.width ?? 0) * Number(a.height ?? 0)
          ? b
          : a
      )
      const fileId = str(largest.file_id)
      if (fileId) media.push({ ...base, kind: 'photo', fileId, fileName: null })
      continue
    }
    if (isObj(m.document)) {
      const d = m.document
      const fileId = str(d.file_id)
      const name = str(d.file_name)
      const mime = str(d.mime_type) ?? ''
      if (!fileId) continue
      if (typeof d.file_size === 'number' && d.file_size > MAX_DOWNLOAD) {
        skipped.push({
          chatId,
          reason: t('main.brief.updates.too_big', {
            name: name ?? t('main.brief.updates.that_file')
          })
        })
        continue
      }
      if (mime === 'application/pdf' || /\.pdf$/i.test(name ?? ''))
        media.push({ ...base, kind: 'pdf', fileId, fileName: name })
      else if (PHOTO_TYPES.includes(mime))
        media.push({ ...base, kind: 'photo', fileId, fileName: name })
      else
        skipped.push({
          chatId,
          reason: t('main.brief.updates.not_media', {
            name: name ?? t('main.brief.updates.that_file')
          })
        })
    }
  }
  return { media, starts, skipped, nextOffset: last === null ? null : last + 1 }
}
