// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AppearanceSettings } from '../../src/renderer/src/settings/AppearanceSettings'
import { TOPICS } from '../../src/core/home/topics'
import type { Appearance, AppearanceChange } from '../../src/shared/ipc'
import { PRESETS, TEXT_FONTS, TITLE_FONTS } from '../../src/shared/look'
import { FIRST_OPEN_CHOICE } from '../../src/shared/look'

afterEach(cleanup)

const mount = (start: Appearance): ReturnType<typeof vi.fn> => {
  let value = start
  const invoke = vi.fn(async (channel: string, p?: AppearanceChange) => {
    if (channel === 'appearance:get') return value
    if (channel === 'settings:lesson-size') return 'small'
    if (channel === 'appearance:set') {
      value = { ...value, ...p, look: { ...value.look, ...p?.look } }
      return value
    }
    return undefined
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
  render(<AppearanceSettings />)
  return invoke
}

const ALL_ON: Appearance = {
  notes: true,
  motion: true,
  topics: null,
  solid: false,
  sounds: true,
  soundVolume: 30,
  theme: 'system',
  look: FIRST_OPEN_CHOICE
}

describe('AppearanceSettings', () => {
  it('shows the notes and motion switches', async () => {
    mount(ALL_ON)
    expect(await screen.findByRole('switch', { name: 'Notes on the start screen' })).toBeTruthy()
    expect(screen.getByRole('switch', { name: 'Let them move' })).toBeTruthy()
  })

  it('turning notes off saves it and disables "Let them move"', async () => {
    const invoke = mount(ALL_ON)
    fireEvent.click(await screen.findByRole('switch', { name: 'Notes on the start screen' }))
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('appearance:set', { notes: false }))
    await waitFor(() =>
      expect(
        (screen.getByRole('switch', { name: 'Let them move' }) as HTMLInputElement).disabled
      ).toBe(true)
    )
  })

  it('lesson text size lives here now: shows the saved size and saves a new one (2026-12-06)', async () => {
    const invoke = mount(ALL_ON)
    const row = await screen.findByRole('radiogroup', { name: 'Lesson text size' })
    await waitFor(() =>
      expect((within(row).getByRole('radio', { name: 'Small' }) as HTMLInputElement).checked).toBe(
        true
      )
    )
    fireEvent.click(within(row).getByRole('radio', { name: 'Large' }))
    expect(invoke).toHaveBeenCalledWith('settings:set-lesson-size', { size: 'large' })
  })

  it('lists every topic, all ticked when no choice was made', async () => {
    mount(ALL_ON)
    const row = await screen.findByRole('group', { name: 'Questions from' })
    const boxes = within(row).getAllByRole('checkbox') as HTMLInputElement[]
    expect(boxes).toHaveLength(TOPICS.length)
    expect(boxes.every((b) => b.checked)).toBe(true)
  })

  it('unticking one topic sends the other eleven', async () => {
    const invoke = mount(ALL_ON)
    const row = await screen.findByRole('group', { name: 'Questions from' })
    fireEvent.click(within(row).getByRole('checkbox', { name: 'Music' }))
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('appearance:set', {
        topics: TOPICS.filter((t) => t !== 'music')
      })
    )
  })

  it('keeps at least one topic', async () => {
    const invoke = mount({
      notes: true,
      motion: true,
      topics: ['physics'],
      solid: false,
      sounds: true,
      soundVolume: 30,
      theme: 'system',
      look: FIRST_OPEN_CHOICE
    })
    const row = await screen.findByRole('group', { name: 'Questions from' })
    const last = within(row).getByRole('checkbox', { name: 'Physics' }) as HTMLInputElement
    expect(last.checked).toBe(true)
    expect(last.disabled).toBe(true)
    fireEvent.click(last)
    expect(invoke).not.toHaveBeenCalledWith('appearance:set', expect.anything())
  })
  it("groups the topic boxes under the row's own name", async () => {
    mount(ALL_ON)
    const group = await screen.findByRole('group', { name: 'Questions from' })
    expect(within(group).getAllByRole('checkbox')).toHaveLength(TOPICS.length)
  })

  it('offers System, Light and Dark, with the stored one chosen', async () => {
    mount({ ...ALL_ON, theme: 'dark' })
    const group = await screen.findByRole('radiogroup', { name: 'Theme' })
    const radios = within(group).getAllByRole('radio') as HTMLInputElement[]
    expect(radios.map((r) => r.closest('label')?.textContent)).toEqual(['System', 'Light', 'Dark'])
    expect((within(group).getByRole('radio', { name: 'Dark' }) as HTMLInputElement).checked).toBe(
      true
    )
    expect(radios.every((r) => !r.disabled)).toBe(true)
  })

  it('saves a new theme, and the row stays enabled with notes off', async () => {
    const invoke = mount({ ...ALL_ON, notes: false })
    fireEvent.click(await screen.findByRole('radio', { name: 'Light' }))
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('appearance:set', { theme: 'light' }))
    await waitFor(() =>
      expect((screen.getByRole('radio', { name: 'Light' }) as HTMLInputElement).checked).toBe(true)
    )
  })
})

describe('"Your look" (new look, batch 3)', () => {
  const root = (name: string): string => document.documentElement.style.getPropertyValue(name)
  afterEach(() => document.documentElement.removeAttribute('style'))

  it('shows the gradient he has, among every preset and his own', async () => {
    mount({ ...ALL_ON, look: { ...FIRST_OPEN_CHOICE, gradient: 'dusk' } })
    const chips = await screen.findByRole('radiogroup', { name: 'Colours' })
    expect(
      within(chips)
        .getAllByRole('radio')
        .map((r) => r.getAttribute('aria-label'))
    ).toEqual(['Plain', 'Paper', 'Ink', 'Dawn', 'Moss', 'Dusk', 'Shore', 'Your own'])
    expect((within(chips).getByRole('radio', { name: 'Dusk' }) as HTMLInputElement).checked).toBe(
      true
    )
  })

  it('picking a preset restyles the app at once and saves only that', async () => {
    const invoke = mount(ALL_ON)
    const chips = await screen.findByRole('radiogroup', { name: 'Colours' })
    fireEvent.click(within(chips).getByRole('radio', { name: 'Moss' }))
    expect(root('--look-h1')).toBe(String(PRESETS.moss.h1))
    expect(root('--look-h2')).toBe(String(PRESETS.moss.h2))
    expect(root('--look-k')).toBe(String(PRESETS.moss.k))
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('appearance:set', { look: { gradient: 'moss' } })
    )
    await waitFor(() =>
      expect((within(chips).getByRole('radio', { name: 'Moss' }) as HTMLInputElement).checked).toBe(
        true
      )
    )
  })

  it('moving a colour makes the gradient his own, starting from the one on screen', async () => {
    const invoke = mount({ ...ALL_ON, look: { ...FIRST_OPEN_CHOICE, gradient: 'ink' } })
    const hue = await screen.findByRole('slider', { name: 'Bottom colour' })
    expect((hue as HTMLInputElement).value).toBe(String(PRESETS.ink.h2))
    fireEvent.change(hue, { target: { value: '120' } })
    expect(root('--look-h2')).toBe('120')
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('appearance:set', {
        look: { gradient: 'own', own: { ...PRESETS.ink, h2: 120 } }
      })
    )
    const strength = screen.getByRole('slider', { name: 'Colour strength' })
    fireEvent.change(strength, { target: { value: '35' } })
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('appearance:set', {
        look: { gradient: 'own', own: { ...PRESETS.ink, h2: 120, k: 0.35 } }
      })
    )
    expect(strength.getAttribute('aria-valuetext')).toBe('35%')
    await waitFor(() =>
      expect((screen.getByRole('radio', { name: 'Your own' }) as HTMLInputElement).checked).toBe(
        true
      )
    )
  })

  it('a colour slider is a strip of colours that says the colour in words, not sand and not degrees (his note, 2026-12-11)', async () => {
    mount({ ...ALL_ON, look: { ...FIRST_OPEN_CHOICE, gradient: 'shore' } })
    const top = await screen.findByRole('slider', { name: 'Top colour' })
    const bottom = screen.getByRole('slider', { name: 'Bottom colour' })
    expect(top.getAttribute('aria-valuetext')).toBe('Yellow')
    expect(bottom.getAttribute('aria-valuetext')).toBe('Blue')
    for (const slider of [top, bottom, screen.getByRole('slider', { name: 'Colour strength' })]) {
      expect(slider.className).toBe('look-range')
      expect(slider.closest('.slider')).toBeNull()
      expect(slider.style.getPropertyValue('--dot')).toMatch(/^oklch\(/)
    }
    fireEvent.change(top, { target: { value: '140' } })
    await waitFor(() => expect(top.getAttribute('aria-valuetext')).toBe('Green'))
  })

  it('the title and text fonts are separate choices, each shown in its own font', async () => {
    const invoke = mount(ALL_ON)
    const titles = await screen.findByRole('radiogroup', { name: 'Title font' })
    const texts = screen.getByRole('radiogroup', { name: 'Text font' })
    expect(within(titles).getAllByRole('radio')).toHaveLength(Object.keys(TITLE_FONTS).length)
    expect(within(texts).getAllByRole('radio')).toHaveLength(Object.keys(TEXT_FONTS).length)
    const literata = within(titles).getByRole('radio', { name: 'Literata' })
    expect(literata.closest('label')!.style.fontFamily).toContain('Literata Variable')
    fireEvent.click(literata)
    expect(root('--font-title')).toBe(TITLE_FONTS.literata.family)
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('appearance:set', { look: { titleFont: 'literata' } })
    )
    fireEvent.click(within(texts).getByRole('radio', { name: "Mac's font" }))
    expect(root('--font')).toBe(TEXT_FONTS.system.family)
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('appearance:set', { look: { textFont: 'system' } })
    )
  })

  it('the sand amount is less, normal or more', async () => {
    const invoke = mount(ALL_ON)
    const sand = await screen.findByRole('radiogroup', { name: 'Sand' })
    expect((within(sand).getByRole('radio', { name: 'Normal' }) as HTMLInputElement).checked).toBe(
      true
    )
    fireEvent.click(within(sand).getByRole('radio', { name: 'More' }))
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('appearance:set', { look: { sand: 'more' } })
    )
  })

  it('a stored value with no look in it still opens, on the first-open look', async () => {
    mount({ notes: true, motion: true, topics: null, theme: 'system' } as Appearance)
    expect(
      ((await screen.findByRole('radio', { name: 'Plain' })) as HTMLInputElement).checked
    ).toBe(true)
  })
})
