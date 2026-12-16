/**
 * The app group's words in Russian (Russian version design 2026-12-03, §3): an IPC validation
 * error he sees through the window, Start fresh's confirmation and an inbox message.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeI18n } from '../../src/shared/i18n'
import { setMainI18n } from '../../src/main/language/i18n'

const handlers = vi.hoisted(() => new Map<string, (e: unknown, p: unknown) => unknown>())
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (e: unknown, p: unknown) => unknown) => handlers.set(channel, fn)
  },
  app: { getPath: () => '/made-up/Application Support/Learning Curve' },
  dialog: {},
  shell: {}
}))

import { registerIpcHandlers } from '../../src/main/lesson/lesson-ipc'
import { registerSetupHandlers } from '../../src/main/setup/setup-ipc'
import { eraseData } from '../../src/main/app/erase'
import { toPaper } from '../../src/main/inbox/actions'
import type { PapersRepo } from '../../src/main/db/papers-repo'
import type { InboxRepo } from '../../src/main/db/inbox-repo'

afterEach(() => setMainI18n(makeI18n('en')))

const register = (): void =>
  registerIpcHandlers(
    ...([{}, {}, {}, {}, {}, {}, '/uploads'] as unknown as Parameters<typeof registerIpcHandlers>)
  )

describe('the app group in Russian', () => {
  it('refuses a wrong text size in Russian, and still in English when English is chosen', async () => {
    register()
    const setSize = handlers.get('settings:set-lesson-size')!
    expect(() => setSize(null, { size: 'huge' })).toThrow('Choose Small, Medium or Large.')
    setMainI18n(makeI18n('ru'))
    expect(() => setSize(null, { size: 'huge' })).toThrow(
      'Выберите размер текста: мелкий, средний или крупный.'
    )
    await expect(
      Promise.resolve().then(() => handlers.get('lesson-sources:add')!(null, {}))
    ).rejects.toThrow('Не указан урок.')
  })

  it('asks for «начать заново» to confirm Start fresh in Russian', async () => {
    setMainI18n(makeI18n('ru'))
    const stop = vi.fn()
    await expect(
      eraseData('start', {
        dir: '/d',
        exists: () => true,
        stop,
        close: () => undefined,
        trash: async () => undefined,
        removeAgent: async () => undefined
      })
    ).rejects.toThrow('Чтобы подтвердить, введите «начать заново».')
    expect(stop).not.toHaveBeenCalled()
  })

  it('says an inbox item is gone in Russian', () => {
    setMainI18n(makeI18n('ru'))
    const deps = {
      papers: {} as PapersRepo,
      inbox: { get: () => null } as unknown as InboxRepo
    }
    expect(() => toPaper(deps, 1, 'p', [])).toThrow('Этого элемента во «Входящих» больше нет.')
  })
})

describe('attaching a file the window names', () => {
  it('refuses a path that is not an existing source file he could have chosen', async () => {
    register()
    const add = handlers.get('lesson-sources:add')!
    for (const path of ['notes.pdf', '/made-up/missing.pdf', '/made-up/../etc/hosts.txt'])
      await expect(
        Promise.resolve().then(() => add(null, { sessionId: 's1', paths: [path] }))
      ).rejects.toThrow('Only PDFs, slides (.pptx), photos and code or text files can be attached.')
  })

  it('setup refuses it too, before the library sees it', async () => {
    const addFile = vi.fn()
    registerSetupHandlers({ addFile } as unknown as Parameters<typeof registerSetupHandlers>[0])
    const add = handlers.get('setup:add-file')!
    await expect(
      Promise.resolve().then(() => add(null, { path: '/made-up/Downloads/guide.pdf' }))
    ).rejects.toThrow('Only PDFs, slides (.pptx), photos and code or text files')
    expect(addFile).not.toHaveBeenCalled()
  })
})
