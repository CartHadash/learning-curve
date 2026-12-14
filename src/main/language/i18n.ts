/**
 * The main process's words (Russian version design 2026-12-03, §3): errors and notices he sees,
 * job labels, the summary sheet, the daily brief and Telegram replies. `tMain` always speaks
 * the current language: index.ts hands it the LanguageState's instance, which switches the
 * moment he changes the setting. Until then (and in tests) it speaks English.
 *
 * Only text HE reads goes through here. Prompts, tool results and tool-call errors are read by
 * Claude and stay English.
 */
import type { i18n } from 'i18next'
import { makeI18n, type TFunction } from '../../shared/i18n'

let current: i18n = makeI18n('en')

/** Makes `tMain` speak through this instance (the app's live one, or a test's). */
export function setMainI18n(inst: i18n): void {
  current = inst
}

/** The main process's `t`, in the current language. */
export const tMain = ((...args: unknown[]) =>
  (current.t as unknown as (...a: unknown[]) => string)(...args)) as unknown as TFunction

/** The locale for dates and numbers in the main process's text: 'ru', or today's 'en-GB'. */
export const mainLocale = (): string => (current.language === 'ru' ? 'ru' : 'en-GB')
