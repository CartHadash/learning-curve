import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeI18n } from '../../src/shared/i18n'
import { setMainI18n } from '../../src/main/language/i18n'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { InboxRepo } from '../../src/main/db/inbox-repo'
import { TelegramIntake, type TgClient } from '../../src/main/telegram/telegram-intake'
import { TelegramClient, TgApiError } from '../../src/main/telegram/telegram-client'
import type { FileJob } from '../../src/core/pipeline/types'

const ME = 111
const TOKEN = '123456:SECRET-made-up-token'
let inbox: InboxRepo
let settings: Map<string, string>
let sent: Array<[number, string]>
let queue: unknown[][]
let failNext: Error | null
let badFiles: Set<string>
let added: string[][]
let setCalls: Array<[number, { subjectId?: string }]>
let savedNames: Array<string | null>
let addFails: boolean

const photo = (id: number, caption?: string, chat = ME): unknown => ({
  update_id: id,
  message: {
    message_id: id,
    date: 1_800_000_000 + id,
    chat: { type: 'private', id: chat, first_name: 'Sam' },
    caption,
    photo: [{ file_id: `f${id}`, width: 10, height: 10 }]
  }
})
const fake: TgClient = {
  getUpdates: async (offset) => {
    if (failNext) {
      const e = failNext
      failNext = null
      throw e
    }
    const batch = queue.shift() ?? []
    return batch.filter((u) => offset === null || (u as { update_id: number }).update_id >= offset)
  },
  getFile: async (fileId) => {
    if (badFiles.has(fileId)) throw new TgApiError(400, 'Bad Request: file is too big')
    return `photos/${fileId}.jpg`
  },
  download: async () => new Uint8Array([1, 2, 3]),
  send: async (chatId, text) => {
    sent.push([chatId, text])
  }
}

let intake: TelegramIntake
beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  inbox = new InboxRepo(db)
  settings = new Map()
  sent = []
  queue = []
  failNext = null
  badFiles = new Set()
  added = []
  setCalls = []
  savedNames = []
  addFails = false
  intake = new TelegramIntake({
    inbox,
    settings: {
      get: (k) => settings.get(k) ?? null,
      set: (k, v) => (v === null ? settings.delete(k) : settings.set(k, v))
    },
    client: () => fake,
    savePhoto: async (name) => `/uploads/${name}`,
    savePdf: (name) => {
      savedNames.push(name)
      return '/tg/doc.pdf'
    },
    guessSubject: (t) => (/AA HL/.test(t) ? 'math-aa-hl' : null),
    emit: () => undefined,
    pipeline: () => ({
      add: async (paths) => {
        if (addFails) throw new Error('made-up failure')
        added.push(paths)
        return paths.map((_, i) => ({ fileId: 40 + i, subjectId: null }) as FileJob)
      },
      set: (fileId, patch) => {
        setCalls.push([fileId, patch])
        return { fileId } as FileJob
      }
    })
  })
})

const pdf = (id: number, caption?: string): unknown => ({
  update_id: id,
  message: {
    message_id: id,
    date: 1_800_000_000 + id,
    chat: { type: 'private', id: ME },
    caption,
    document: { file_id: `d${id}`, file_name: 'made-up pack.pdf', mime_type: 'application/pdf' }
  }
})

describe('TelegramIntake', () => {
  it('a group chat linked before private chats became the rule counts as unlinked', () => {
    settings.set('tg_chat', '-1001234')
    expect(intake.status().linked).toBe(false)
  })
  it('/start from an unlinked chat becomes the link candidate; linking accepts that chat', async () => {
    queue.push([
      {
        update_id: 1,
        message: {
          message_id: 1,
          date: 1,
          chat: { type: 'private', id: ME, first_name: 'Sam' },
          text: '/start'
        }
      }
    ])
    await intake.pollOnce()
    expect(intake.status()).toMatchObject({ linked: false, candidate: { chatId: ME, name: 'Sam' } })
    await intake.link(ME)
    expect(intake.status()).toMatchObject({ linked: true, chatName: 'Sam', candidate: null })
    expect(sent[0][0]).toBe(ME)
  })

  it('media from the linked chat becomes inbox items, grouped, with the caption as note, and the bot replies', async () => {
    settings.set('tg_chat', String(ME))
    queue.push([photo(5, 'AA HL P2 Q4-7'), photo(6), photo(7, undefined, 999)])
    expect(await intake.pollOnce()).toBe(2)
    const items = inbox.list('new')
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      folder: 'telegram',
      note: 'AA HL P2 Q4-7',
      subjectId: 'math-aa-hl'
    })
    expect(items[0].files.map((f) => f.upload)).toEqual(['/uploads/f5.jpg', '/uploads/f6.jpg'])
    expect(sent).toEqual([[ME, 'Got it: 2 photos in your inbox.']])
  })

  it('an update seen once is never processed again (offset saved)', async () => {
    settings.set('tg_chat', String(ME))
    queue.push([photo(5)], [photo(5), photo(6)])
    await intake.pollOnce()
    expect(settings.get('tg_offset')).toBe('6')
    await intake.pollOnce()
    expect(inbox.list('new').flatMap((i) => i.files)).toHaveLength(2)
  })

  it('a non-PDF document is skipped with a short reply', async () => {
    settings.set('tg_chat', String(ME))
    queue.push([
      {
        update_id: 9,
        message: {
          message_id: 9,
          date: 1,
          chat: { type: 'private', id: ME },
          document: { file_id: 'z', file_name: 'notes.zip', mime_type: 'application/zip' }
        }
      }
    ])
    expect(await intake.pollOnce()).toBe(0)
    expect(sent[0][1]).toMatch(/notes\.zip is not a photo or PDF/)
  })

  it('a failing network sets an error without the token in it, and pollOnce resolves', async () => {
    settings.set('tg_chat', String(ME))
    failNext = new Error('network down')
    await expect(intake.pollOnce()).resolves.toBe(0)
    expect(intake.status().error).toMatch(/couldn.t reach Telegram/i)
    expect(intake.status().error).not.toContain(TOKEN)
  })
})

describe('TelegramIntake: PDFs into the file pipeline', () => {
  it('a PDF from the linked chat is prepared on arrival, with the caption’s subject', async () => {
    settings.set('tg_chat', String(ME))
    queue.push([pdf(20, 'AA HL pack')])
    expect(await intake.pollOnce()).toBe(1)
    expect(added).toEqual([['/tg/doc.pdf']])
    expect(setCalls).toEqual([[40, { subjectId: 'math-aa-hl' }]])
    expect(inbox.list('new')[0]).toMatchObject({ kind: 'pdf', subjectId: 'math-aa-hl' })
  })

  it('photos are prepared too; a PDF with no subject in its caption is left to the guess', async () => {
    settings.set('tg_chat', String(ME))
    queue.push([photo(21, 'AA HL P1'), pdf(22)])
    await intake.pollOnce()
    expect(added).toEqual([['/uploads/f21.jpg'], ['/tg/doc.pdf']])
    expect(setCalls).toEqual([[40, { subjectId: 'math-aa-hl' }]])
  })

  it('a PDF is saved under the name it was sent with', async () => {
    settings.set('tg_chat', String(ME))
    queue.push([pdf(24)])
    await intake.pollOnce()
    expect(savedNames).toEqual(['made-up pack.pdf'])
  })

  it('a pipeline that fails still leaves the PDF in the inbox', async () => {
    settings.set('tg_chat', String(ME))
    addFails = true
    queue.push([pdf(23)])
    expect(await intake.pollOnce()).toBe(1)
    expect(inbox.list('new')).toHaveLength(1)
    expect(intake.status().error).toBeNull()
  })
})

describe('TelegramClient', () => {
  it('never puts the token in an error message', async () => {
    const client = new TelegramClient(TOKEN, async (url) => {
      throw new Error(`request to ${String(url)} failed`)
    })
    const e = (await client.getUpdates(null, 0).catch((x: unknown) => x)) as Error
    expect(String(e.message)).not.toContain('SECRET')
    expect(String(e.message)).toContain('[token]')
  })
})

describe('TelegramIntake: stopping, unlinking and bad files', () => {
  it('a file Telegram can never give is left out with a reply, and the rest still arrive', async () => {
    settings.set('tg_chat', String(ME))
    badFiles.add('f5')
    queue.push([photo(5), photo(6)])
    expect(await intake.pollOnce()).toBe(1)
    expect(settings.get('tg_offset')).toBe('7')
    expect(sent.some(([, t]) => /too big/.test(t))).toBe(true)
    expect(intake.status().error).toBeNull()
  })

  it('a round still running when he unlinks changes nothing', async () => {
    settings.set('tg_chat', String(ME))
    settings.set('tg_offset', '50')
    let release: (u: unknown[]) => void = () => undefined
    const slow: TgClient = { ...fake, getUpdates: () => new Promise((r) => (release = r)) }
    const i2 = new TelegramIntake({
      inbox,
      settings: {
        get: (k) => settings.get(k) ?? null,
        set: (k, v) => (v === null ? settings.delete(k) : settings.set(k, v))
      },
      client: () => slow,
      savePhoto: async (name) => `/uploads/${name}`,
      savePdf: () => '/tg/doc.pdf',
      guessSubject: () => null,
      emit: () => undefined
    })
    const round = i2.pollOnce()
    i2.unlink()
    release([photo(60)])
    expect(await round).toBe(0)
    expect(settings.get('tg_offset')).toBeUndefined()
    expect(inbox.list('all')).toHaveLength(0)
    expect(i2.status().error).toBeNull()
  })

  it('stop then start leaves one poll loop, not two', async () => {
    settings.set('tg_chat', String(ME))
    const pending: Array<(u: unknown[]) => void> = []
    const counting: TgClient = { ...fake, getUpdates: () => new Promise((r) => pending.push(r)) }
    const i3 = new TelegramIntake({
      inbox,
      settings: {
        get: (k) => settings.get(k) ?? null,
        set: (k, v) => (v === null ? settings.delete(k) : settings.set(k, v))
      },
      client: () => counting,
      savePhoto: async (name) => `/uploads/${name}`,
      savePdf: () => '/tg/doc.pdf',
      guessSubject: () => null,
      emit: () => undefined,
      sleep: async () => undefined
    })
    const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0))
    i3.start()
    await tick()
    i3.stop()
    i3.start()
    await tick()
    expect(pending).toHaveLength(2)
    pending[0]([]) // the old loop's round ends: it must not poll again
    await tick()
    expect(pending).toHaveLength(2)
    pending[1]([]) // the current loop carries on
    await tick()
    expect(pending).toHaveLength(3)
    i3.stop()
  })

  it('links only the chat he was shown', async () => {
    queue.push([
      {
        update_id: 1,
        message: {
          message_id: 1,
          date: 1,
          chat: { type: 'private', id: ME, first_name: 'Sam' },
          text: '/start'
        }
      }
    ])
    await intake.pollOnce()
    await expect(intake.link(999)).rejects.toThrow(/changed/)
    await intake.link(ME)
    expect(intake.status().linked).toBe(true)
  })

  /** Like Telegram: keeps every update until a later offset confirms it was read. */
  const server = (updates: unknown[]): TgClient => ({
    ...fake,
    getUpdates: async (offset) =>
      updates.filter((u) => offset === null || (u as { update_id: number }).update_id >= offset)
  })
  const intakeWith = (client: TgClient): TelegramIntake =>
    new TelegramIntake({
      inbox,
      settings: {
        get: (k) => settings.get(k) ?? null,
        set: (k, v) => (v === null ? settings.delete(k) : settings.set(k, v))
      },
      client: () => client,
      savePhoto: async (name) => `/uploads/${name}`,
      savePdf: () => '/tg/doc.pdf',
      guessSubject: () => null,
      emit: () => undefined
    })
  const start = {
    update_id: 1,
    message: {
      message_id: 1,
      date: 1,
      chat: { type: 'private', id: ME, first_name: 'Sam' },
      text: '/start'
    }
  }

  it('photos sent before the chat is linked are kept, and arrive once it is', async () => {
    const tg = server([start, photo(2)])
    const first = intakeWith(tg)
    await first.pollOnce()
    expect(inbox.list('new')).toHaveLength(0)
    await first.link(ME)
    expect(await first.pollOnce()).toBe(1)
    expect(inbox.list('new')[0].files.map((f) => f.upload)).toEqual(['/uploads/f2.jpg'])
  })

  it('a chat waiting to be linked survives a restart', async () => {
    const tg = server([start])
    await intakeWith(tg).pollOnce()
    const restarted = intakeWith(tg) // the app was quit before he pressed Link
    await restarted.pollOnce()
    expect(restarted.status().candidate).toEqual({ chatId: ME, name: 'Sam' })
  })

  it('Telegram errors read as sentences', async () => {
    failNext = new TgApiError(401, 'Unauthorized')
    await intake.pollOnce()
    expect(intake.status().error).toBe(
      'Telegram refused the bot token. Paste it again from @BotFather.'
    )
    failNext = new TypeError('fetch failed')
    await intake.pollOnce()
    expect(intake.status().error).toBe(
      "Couldn't reach Telegram. It tries again by itself when the connection is back."
    )
  })

  it('a poll that hangs (after the Mac wakes) gives up and lets the next one start', async () => {
    vi.useFakeTimers()
    let aborted = 0
    const hanging: TgClient = {
      ...fake,
      getUpdates: () => new Promise(() => undefined),
      abort: () => {
        aborted++
      }
    }
    const round = intakeWith(hanging).pollOnce(50)
    await vi.advanceTimersByTimeAsync(65_000)
    await expect(round).resolves.toBe(0)
    expect(aborted).toBe(1)
    vi.useRealTimers()
  })

  it('while waiting to be linked it polls calmly, not in a tight loop', async () => {
    let polls = 0
    const naps: number[] = []
    const tg: TgClient = {
      ...server([start]),
      getUpdates: async () => {
        polls++
        return [start] // Telegram answers at once while an update is unread
      }
    }
    let wake: () => void = () => undefined
    const calm = new TelegramIntake({
      inbox,
      settings: {
        get: (k) => settings.get(k) ?? null,
        set: (k, v) => (v === null ? settings.delete(k) : settings.set(k, v))
      },
      client: () => tg,
      savePhoto: async (name) => `/uploads/${name}`,
      savePdf: () => '/tg/doc.pdf',
      guessSubject: () => null,
      emit: () => undefined,
      sleep: (ms) => {
        naps.push(ms)
        return new Promise<void>((r) => (wake = r))
      }
    })
    calm.start()
    await vi.waitFor(() => expect(naps.length).toBe(1))
    expect(polls).toBe(1) // one poll, then a pause before the next
    expect(naps[0]).toBeGreaterThanOrEqual(5_000)
    calm.stop()
    wake()
  })
})

describe('TelegramIntake in Russian', () => {
  afterEach(() => setMainI18n(makeI18n('en')))

  it('the bot answers him in Russian after /start and when photos arrive', async () => {
    setMainI18n(makeI18n('ru'))
    queue.push([
      {
        update_id: 1,
        message: {
          message_id: 1,
          date: 1,
          chat: { type: 'private', id: ME, first_name: 'Sam' },
          text: '/start'
        }
      }
    ])
    await intake.pollOnce()
    await intake.link(ME)
    expect(sent[0][1]).toMatch(/^Готово, бот связан\./)
    queue.push([photo(5), photo(6)])
    await intake.pollOnce()
    expect(sent[1][1]).toBe('Получено: 2 фото уже во «Входящих».')
  })

  it('a Telegram error reads in Russian', async () => {
    setMainI18n(makeI18n('ru'))
    failNext = new TypeError('fetch failed')
    await intake.pollOnce()
    expect(intake.status().error).toMatch(/^Не удалось связаться с Telegram/)
  })
})
