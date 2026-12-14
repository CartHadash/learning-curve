/** Telegram intake: the token lives encrypted (Keychain-backed safeStorage) in settings. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'path'
import { app, powerMonitor, safeStorage } from 'electron'
import type { InboxRepo } from '../db/inbox-repo'
import type { SubjectsRepo } from '../db/subjects-repo'
import type { SettingsStore } from '../language/language-start'
import { saveUpload } from '../lesson/uploads'
import { tMain } from '../language/i18n'
import type { TurnUpdate } from '../../shared/ipc'
import { TelegramIntake } from './telegram-intake'
import { TelegramClient } from './telegram-client'
import { registerTelegramHandlers } from './telegram-ipc'

export function registerTelegram(deps: {
  inbox: InboxRepo
  settings: SettingsStore
  subjects: SubjectsRepo
  uploadsDir: string
  emit: (u: TurnUpdate) => void
}): { telegram: TelegramIntake; telegramToken: () => string | null } {
  const {
    inbox: inboxRepo,
    settings: settingsStore,
    subjects: subjectsRepo,
    uploadsDir,
    emit
  } = deps
  let tgClient: { token: string; client: TelegramClient } | null = null
  const telegramToken = (): string | null => {
    const stored = settingsStore.get('tg_token')
    if (!stored || !safeStorage.isEncryptionAvailable()) return null
    try {
      return safeStorage.decryptString(Buffer.from(stored, 'base64'))
    } catch {
      return null
    }
  }
  const telegramDir = join(app.getPath('userData'), 'telegram')
  const telegram = new TelegramIntake({
    inbox: inboxRepo,
    settings: settingsStore,
    client: () => {
      const token = telegramToken()
      if (!token) return null
      if (tgClient?.token !== token) tgClient = { token, client: new TelegramClient(token) }
      return tgClient.client
    },
    savePhoto: async (name, bytes) => (await saveUpload(name, bytes, { dir: uploadsDir })).path,
    savePdf: (bytes) => {
      mkdirSync(telegramDir, { recursive: true })
      const path = join(telegramDir, `${randomUUID()}.pdf`)
      writeFileSync(path, bytes)
      return path
    },
    guessSubject: (text) => subjectsRepo.matchSubject(text),
    emit: () => emit({ sessionId: '', kind: 'inbox', data: null })
  })
  registerTelegramHandlers({
    intake: telegram,
    settings: settingsStore,
    hasToken: () => !!settingsStore.get('tg_token'),
    tokenProblem: () =>
      settingsStore.get('tg_token') && !telegramToken()
        ? tMain('main.app.secrets.token_unreadable')
        : null,
    saveToken: (token) => {
      if (!safeStorage.isEncryptionAvailable())
        throw new Error(tMain('main.app.secrets.no_keychain_token'))
      settingsStore.set('tg_token', safeStorage.encryptString(token).toString('base64'))
    },
    clearToken: () => {
      settingsStore.set('tg_token', null)
      tgClient = null
    }
  })
  telegram.start()
  // After sleep the waiting long poll is often a dead connection: start a fresh one at once.
  powerMonitor.on('resume', () => {
    telegram.stop()
    telegram.start()
  })
  app.on('before-quit', () => telegram.stop())
  return { telegram, telegramToken }
}
