// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { SettingsScreen } from '../../src/renderer/src/settings/SettingsScreen'
import { SETTINGS_SECTIONS, type SettingsSection } from '../../src/renderer/src/settings/sections'
import { viewWith } from './ai-fixtures'
import { FIRST_OPEN_CHOICE } from '../../src/shared/look'

afterEach(cleanup)

// Made-up data only.
const todayView = (connected: boolean): unknown => ({
  date: '2026-12-01',
  examDate: '2027-05-01',
  daysLeft: 151,
  deadlines: [],
  plan: [],
  mistakes: [],
  toddle: { connected, error: null, fetchedAt: null }
})

const mount = (
  connected = false,
  subjects: unknown = undefined,
  examDateSet = false
): ReturnType<typeof vi.fn> => {
  const invoke = vi.fn(async (channel: string) => {
    switch (channel) {
      case 'ai:get':
        return viewWith('claude-sub')
      case 'today:get':
      case 'today:set':
        return { ...(todayView(connected) as object), examDateSet }
      case 'subjects:list':
        return subjects
      case 'toddle:connect':
        throw new Error(
          "Error invoking remote method 'toddle:connect': Error: Paste the calendar subscription link from Toddle; it starts with https:// or webcal://."
        )
      case 'library:get':
        return { folders: [], status: { state: 'idle' }, errors: [] }
      case 'brief:get':
        return {
          on: false,
          time: '07:30',
          mac: true,
          telegram: false,
          lastSentAt: null,
          telegramLinked: false
        }
      case 'telegram:status':
        return { hasToken: false, linked: null, candidate: null, error: null }
      case 'app:data-info':
        return { dir: '/tmp/x', bytes: 0 }
      case 'appearance:get':
        return { notes: true, motion: true, topics: null, theme: 'system', look: FIRST_OPEN_CHOICE }
      case 'personas:list':
        return { defaultId: 'guided', entries: [] }
      case 'pipeline:vision':
        return true
      case 'pipeline:set-vision':
        return false
      default:
        return undefined
    }
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
  return invoke
}

const show = (section: SettingsSection, onSection = vi.fn(), inboxCount = 0): void => {
  render(
    <SettingsScreen
      section={section}
      onSection={onSection}
      inboxCount={inboxCount}
      inbox={<p>inbox here</p>}
    />
  )
}

const NAMES = [
  'General',
  'AI model',
  'Appearance',
  'Sound',
  'Personas',
  'Inbox',
  'Connections',
  'Daily brief',
  'Library folders',
  'Your data',
  'Guide'
]

describe('SettingsScreen', () => {
  it('lists every section, marks the open one and titles the pane with it', () => {
    mount()
    show('connections')
    const list = screen.getByRole('navigation', { name: 'Settings' })
    const buttons = within(list).getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(NAMES)
    expect(SETTINGS_SECTIONS).toHaveLength(NAMES.length)
    expect(
      within(list).getByRole('button', { name: 'Connections' }).getAttribute('aria-current')
    ).toBe('page')
    expect(within(list).getByRole('button', { name: 'General' }).getAttribute('aria-current')).toBe(
      null
    )
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Connections')
  })

  it('opens the section he picks', () => {
    mount()
    const onSection = vi.fn()
    show('general', onSection)
    fireEvent.click(screen.getByRole('button', { name: 'Daily brief' }))
    expect(onSection).toHaveBeenCalledWith('brief')
  })

  it('shows the Inbox count in the list', () => {
    mount()
    show('general', vi.fn(), 2)
    expect(screen.getByRole('button', { name: 'Inbox, 2 new' })).toBeTruthy()
  })

  it('General holds the language as one row', () => {
    mount()
    show('general')
    const row = screen.getByRole('group', { name: 'Language' })
    expect(within(row).getByRole('radio', { name: 'Русский' })).toBeTruthy()
  })

  it('AI model loads the providers and the Claude sign-in', async () => {
    const invoke = mount()
    show('ai')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('AI model')
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('ai:get', undefined))
    // The Claude card asks once the view has come.
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('claude:status', undefined))
  })

  it('Inbox shows its own screen in the pane, and Subjects is no longer a section', () => {
    mount()
    show('inbox')
    expect(screen.getByText('inbox here')).toBeTruthy()
    const list = screen.getByRole('navigation', { name: 'Settings' })
    expect(within(list).queryByRole('button', { name: 'Subjects' })).toBeNull()
  })

  it('Deadlines changes the exam date', async () => {
    const invoke = mount(true)
    show('connections')
    const row = await screen.findByRole('group', { name: 'Exams start' })
    const date = row.querySelector('input[type="date"]') as HTMLInputElement
    expect(within(row).getByLabelText('Exams start')).toBe(date)
    expect(date.value).toBe('2027-05-01')
    fireEvent.change(date, { target: { value: '2027-05-04' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save the exam date' }))
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('today:set', { examDate: '2027-05-04' })
    )
  })

  describe('Toddle and the exam countdown', () => {
    const school = [{ id: 'math', name: 'Math', track: false }]
    const track = [{ id: 'chess', name: 'Chess', track: true }]
    const shown = async (): Promise<boolean> => {
      await screen.findByRole('heading', { name: 'Telegram' })
      await new Promise((r) => setTimeout(r, 20))
      return !!screen.queryByRole('heading', { name: 'Toddle calendar' })
    }

    it('are shown to a learner with a school subject', async () => {
      mount(false, school)
      show('connections')
      expect(await shown()).toBe(true)
      expect(await screen.findByRole('group', { name: 'Exams start' })).toBeTruthy()
    })

    it('are hidden from someone who only learns things for themselves', async () => {
      mount(false, track)
      show('connections')
      expect(await shown()).toBe(false)
      cleanup()
      mount(false, [])
      show('connections')
      expect(await shown()).toBe(false)
    })

    it('stay for anyone who already connected Toddle or set the exam date', async () => {
      mount(true, [])
      show('connections')
      expect(await shown()).toBe(true)
      cleanup()
      mount(false, [], true)
      show('connections')
      expect(await shown()).toBe(true)
    })
  })

  it('Deadlines says why a Toddle link was refused', async () => {
    mount(false)
    show('connections')
    fireEvent.change(await screen.findByLabelText('Toddle calendar link'), {
      target: { value: 'not a link' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Connect Toddle' }))
    expect(await screen.findByText(/Paste the calendar subscription link/)).toBeTruthy()
  })

  it('Daily brief turns on and off with switches', async () => {
    mount()
    show('brief')
    const on = await screen.findByRole('switch', { name: 'Daily brief' })
    expect((on as HTMLInputElement).checked).toBe(false)
    expect(screen.getByRole('switch', { name: 'On this Mac' })).toBeTruthy()
  })

  it('Library folders has the switch for formulas and graphs on slides, on by default', async () => {
    const invoke = mount()
    show('folders')
    const on = await screen.findByRole('switch', { name: 'Read formulas and graphs on slides' })
    await waitFor(() => expect((on as HTMLInputElement).checked).toBe(true))
    fireEvent.click(on)
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('pipeline:set-vision', { on: false }))
    await waitFor(() => expect((on as HTMLInputElement).checked).toBe(false))
  })

  it('Guide comes last and opens on How it works', () => {
    mount()
    const onSection = vi.fn()
    show('general', onSection)
    const list = screen.getByRole('navigation', { name: 'Settings' })
    const last = within(list).getAllByRole('button').at(-1)!
    expect(last.textContent).toBe('Guide')
    fireEvent.click(last)
    expect(onSection).toHaveBeenCalledWith('guide')
    cleanup()
    show('guide')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Guide')
    const tab = screen.getByRole('tab', { name: 'How it works' })
    expect(tab.getAttribute('aria-selected')).toBe('true')
  })

  it('every section opens without an error', async () => {
    mount()
    for (const s of SETTINGS_SECTIONS) {
      show(s)
      // Inbox brings its own screen and heading; the rest are titled here.
      if (s === 'inbox') expect(screen.getByText(`${s} here`)).toBeTruthy()
      else expect(await screen.findByRole('heading', { level: 1 })).toBeTruthy()
      cleanup()
    }
  })
})
