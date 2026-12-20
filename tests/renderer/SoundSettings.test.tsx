// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { FIRST_OPEN_CHOICE } from '../../src/shared/look'
import type { Appearance, AppearanceChange } from '../../src/shared/ipc'

const played = vi.hoisted(() => ({ calls: [] as string[] }))
vi.mock('../../src/renderer/src/sound/sounds', async (orig) => ({
  ...(await orig<typeof import('../../src/renderer/src/sound/sounds')>()),
  playSound: (name: string) => void played.calls.push(name)
}))
import { SoundSettings } from '../../src/renderer/src/settings/SoundSettings'

afterEach(() => {
  cleanup()
  played.calls.length = 0
})

const START: Appearance = {
  notes: true,
  motion: true,
  topics: null,
  solid: false,
  sounds: true,
  soundVolume: 30,
  theme: 'dark',
  look: FIRST_OPEN_CHOICE
}

function mount(start: Appearance = START): ReturnType<typeof vi.fn> {
  let value = start
  const invoke = vi.fn(async (channel: string, p?: AppearanceChange) => {
    if (channel === 'appearance:get') return value
    if (channel === 'appearance:set') {
      value = { ...value, ...p } as Appearance
      return value
    }
    return undefined
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
  render(<SoundSettings />)
  return invoke
}

describe('SoundSettings', () => {
  it('turns button sounds off with a switch, and the switch itself says so', async () => {
    const invoke = mount()
    fireEvent.click(await screen.findByRole('switch', { name: 'Button sounds' }))
    expect(played.calls).toEqual(['off'])
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('appearance:set', { sounds: false }))
    // With sounds off there is no volume to set.
    await waitFor(() => expect(screen.queryByRole('slider')).toBeNull())
  })

  it('stores the volume when the slider is let go, then plays a soft click', async () => {
    const invoke = mount()
    const slider = await screen.findByRole('slider')
    fireEvent.change(slider, { target: { value: '60' } })
    expect(invoke).not.toHaveBeenCalledWith('appearance:set', expect.anything())
    fireEvent.pointerUp(slider)
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('appearance:set', { soundVolume: 60 }))
    await waitFor(() => expect(played.calls).toEqual(['soft']))
    expect(screen.getByText('60%')).toBeTruthy()
  })
})
