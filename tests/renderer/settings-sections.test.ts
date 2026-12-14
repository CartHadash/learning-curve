import { describe, expect, it } from 'vitest'
import { SETTINGS_SECTIONS } from '../../src/renderer/src/settings/sections'

describe('SETTINGS_SECTIONS', () => {
  it('puts AI model second, under General', () => {
    expect(SETTINGS_SECTIONS[1]).toBe('ai')
  })

  it('puts Guide last', () => {
    expect(SETTINGS_SECTIONS.at(-1)).toBe('guide')
  })
})

describe('Connections', () => {
  it('holds Toddle and Telegram, so neither has a section of its own', () => {
    expect(SETTINGS_SECTIONS).toContain('connections')
    expect(SETTINGS_SECTIONS).not.toContain('deadlines')
    expect(SETTINGS_SECTIONS).not.toContain('telegram')
  })
})
