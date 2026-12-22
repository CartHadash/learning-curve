import { describe, expect, it } from 'vitest'
import { classifyError, errorMessage } from '../../src/core/engine/errors'
import { makeI18n } from '../../src/shared/i18n'

describe('classifyError', () => {
  it('maps SDK error codes', () => {
    expect(classifyError({ sdkError: 'authentication_failed' })).toBe('signed-out')
    expect(classifyError({ sdkError: 'rate_limit' })).toBe('quota')
    expect(classifyError({ sdkError: 'billing_error' })).toBe('quota')
    expect(classifyError({ sdkError: 'overloaded' })).toBe('busy')
    expect(classifyError({ sdkError: 'server_error' })).toBe('busy')
    expect(classifyError({ sdkError: 'unknown' })).toBe('other')
  })

  it('a conversation refused because its instructions changed goes on from the transcript', () => {
    expect(
      classifyError({
        message:
          'API Error: 400 messages.1.content.0: thinking block is bound to a different conversation'
      })
    ).toBe('resume-failed')
  })

  it('falls back to the message text', () => {
    expect(classifyError({ message: 'Error: not logged in. Please run /login' })).toBe('signed-out')
    expect(classifyError({ message: 'Claude AI usage limit reached|1794920000' })).toBe('quota')
    expect(classifyError({ message: 'getaddrinfo ENOTFOUND api.anthropic.com' })).toBe('network')
    expect(classifyError({ message: 'No conversation found with session ID: abc' })).toBe(
      'resume-failed'
    )
    expect(classifyError({ message: 'something odd' })).toBe('other')
  })
})

describe('errorMessage', () => {
  it('says Stopped. for a stopped job', () => {
    expect(errorMessage('stopped')).toBe('Stopped.')
  })

  it('gives the plain-English fix for each case', () => {
    expect(errorMessage('signed-out')).toBe(
      'Claude Code is signed out. Open Terminal, run `claude auth login`, then press Retry.'
    )
    expect(errorMessage('quota')).toBe(
      'Your Claude plan’s usage limit is used up for now. Press Retry once it resets, or choose another AI in Settings › AI model.'
    )
    expect(errorMessage('network')).toContain('internet')
    expect(errorMessage('key-refused')).toBe(
      "The AI service didn't accept the key. Check it in Settings › AI model."
    )
    expect(errorMessage('other', 'boom')).toContain('boom')
  })
})

describe('errorMessage in Russian (Russian version 2026-12-03)', () => {
  const tRu = makeI18n('ru').t
  it('speaks the language of the t it is given', () => {
    expect(errorMessage('quota', undefined, tRu)).toBe(
      'Лимит использования Вашего тарифа Claude пока исчерпан. Нажмите «Повторить», когда он обновится, или выберите другой ИИ в Настройках › Модель ИИ.'
    )
    expect(errorMessage('stopped', undefined, tRu)).toBe('Остановлено.')
    expect(errorMessage('signed-out', undefined, tRu)).toContain('`claude auth login`')
  })

  it('keeps the detail, and leaves the brackets out without one', () => {
    expect(errorMessage('other', 'boom', tRu)).toMatch(/^Что-то пошло не так.*\(boom\)/)
    expect(errorMessage('other', undefined, tRu)).not.toContain('(')
  })
})
