import { describe, expect, it } from 'vitest'
import { parseUpdates } from '../../src/core/telegram/updates'

// Made-up updates in the Bot API's shape.
const ME = 111
const photo = (id: number, chat = ME, caption?: string): unknown => ({
  update_id: id,
  message: {
    message_id: id,
    date: 1_800_000_000 + id,
    chat: { type: 'private', id: chat, first_name: 'Sam' },
    caption,
    photo: [
      { file_id: `small-${id}`, file_unique_id: 's', width: 90, height: 120, file_size: 1000 },
      { file_id: `big-${id}`, file_unique_id: 'b', width: 960, height: 1280, file_size: 90000 },
      { file_id: `mid-${id}`, file_unique_id: 'm', width: 320, height: 427, file_size: 9000 }
    ]
  }
})
const doc = (id: number, mime: string, name: string): unknown => ({
  update_id: id,
  message: {
    message_id: id,
    date: 1_800_000_000 + id,
    chat: { type: 'private', id: ME, first_name: 'Sam' },
    document: { file_id: `doc-${id}`, file_name: name, mime_type: mime }
  }
})
const text = (id: number, chat: number, t: string, name = 'Someone'): unknown => ({
  update_id: id,
  message: {
    message_id: id,
    date: 1_800_000_000,
    chat: { type: 'private', id: chat, first_name: name },
    text: t
  }
})

describe('parseUpdates', () => {
  it('parses photos (largest size), PDFs and captions from the linked chat', () => {
    const r = parseUpdates(
      [
        photo(5, ME, 'AA HL P2 Q4-7'),
        doc(6, 'application/pdf', 'Unit test.pdf'),
        doc(7, 'image/heic', 'scan.heic'),
        doc(8, 'application/zip', 'notes.zip')
      ],
      ME
    )
    expect(r.media).toEqual([
      {
        updateId: 5,
        chatId: ME,
        kind: 'photo',
        fileId: 'big-5',
        fileName: null,
        caption: 'AA HL P2 Q4-7',
        date: 1_800_000_005
      },
      {
        updateId: 6,
        chatId: ME,
        kind: 'pdf',
        fileId: 'doc-6',
        fileName: 'Unit test.pdf',
        caption: null,
        date: 1_800_000_006
      },
      {
        updateId: 7,
        chatId: ME,
        kind: 'photo',
        fileId: 'doc-7',
        fileName: 'scan.heic',
        caption: null,
        date: 1_800_000_007
      }
    ])
    expect(r.skipped).toEqual([{ chatId: ME, reason: 'notes.zip is not a photo or PDF' }])
  })

  it('ignores other chats and reports /start from unlinked chats', () => {
    const linked = parseUpdates([photo(1, 999), text(2, 999, '/start')], ME)
    expect(linked.media).toEqual([])
    expect(linked.starts).toEqual([])
    const unlinked = parseUpdates([photo(3, ME), text(4, 222, '/start', 'Sam')], null)
    expect(unlinked.media).toEqual([])
    expect(unlinked.starts).toEqual([{ chatId: 222, name: 'Sam' }])
  })

  it('nextOffset is the last update id + 1', () => {
    expect(parseUpdates([photo(10), photo(12), 'junk'], ME).nextOffset).toBe(13)
    expect(parseUpdates([], ME).nextOffset).toBeNull()
  })
  it('skips files too big to download or in formats the app cannot use, and odd photo lists', () => {
    const big = {
      update_id: 20,
      message: {
        message_id: 20,
        date: 1,
        chat: { type: 'private', id: ME },
        document: {
          file_id: 'b',
          file_name: 'huge.pdf',
          mime_type: 'application/pdf',
          file_size: 30 * 1024 * 1024
        }
      }
    }
    const gif = {
      update_id: 21,
      message: {
        message_id: 21,
        date: 1,
        chat: { type: 'private', id: ME },
        document: { file_id: 'g', file_name: 'anim.gif', mime_type: 'image/gif' }
      }
    }
    const odd = {
      update_id: 22,
      message: { message_id: 22, date: 1, chat: { type: 'private', id: ME }, photo: ['nonsense'] }
    }
    const r = parseUpdates([big, gif, odd], ME)
    expect(r.media).toEqual([])
    expect(r.skipped.map((x) => x.reason)).toEqual([
      'huge.pdf is over the 20 MB Telegram lets bots download',
      'anim.gif is not a photo or PDF'
    ])
    expect(r.nextOffset).toBe(23)
  })

  it('ignores group chats: they cannot be linked, and send nothing in', () => {
    const group = (id: number, chatId: number, extra: object): unknown => ({
      update_id: id,
      message: {
        message_id: id,
        date: 1,
        chat: { type: 'supergroup', id: chatId, title: 'Class' },
        ...extra
      }
    })
    expect(parseUpdates([group(1, -500, { text: '/start' })], null).starts).toEqual([])
    const r = parseUpdates(
      [
        group(2, -500, {
          document: { file_id: 'd', file_name: 'x.pdf', mime_type: 'application/pdf' }
        })
      ],
      -500
    )
    expect(r.media).toEqual([])
    expect(r.nextOffset).toBe(3)
  })
})
