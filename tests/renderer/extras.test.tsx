// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useContext, type JSX } from 'react'
import App from '../../src/renderer/src/App'
import { SettingsScreen } from '../../src/renderer/src/settings/SettingsScreen'
import { FirstRunContext } from '../../src/renderer/src/first-run/FirstRunContext'
import { ExtrasSetting } from '../../src/renderer/src/settings/ExtrasSetting'
import { I18nextProvider } from 'react-i18next'
import { makeI18n } from '../../src/shared/i18n'
import { settle } from './settle'

// The Deadlines screen is swapped for a stub that can turn the extras off, the way the switch in
// Settings does, so the test can watch the screen go while it is open.
vi.mock('../../src/renderer/src/deadlines/DeadlinesScreen', () => ({
  DeadlinesScreen: function Stub(): JSX.Element {
    const first = useContext(FirstRunContext)
    return (
      <div>
        <h1>Deadlines screen</h1>
        <button onClick={() => void first.setTab('deadlines', false)}>Turn Deadlines off</button>
      </div>
    )
  }
}))

vi.mock('../../src/renderer/src/lesson/LessonView', () => ({
  LessonView: (): JSX.Element => <h1>Lesson screen</h1>
}))

afterEach(cleanup)

const now = new Date().toISOString()
const lesson = {
  id: 's1',
  title: 'Where a line meets a plane',
  goal: 'planes',
  phase: 'teaching',
  kind: 'lesson',
  targets: [],
  plan: null,
  probe: null,
  currentNodeId: null,
  model: 'sonnet',
  effort: 'high',
  createdAt: now,
  updatedAt: now
}

/** Both tabs at once, for the tests that don't tell them apart. */
let extras: boolean
let papersOnly: boolean
/** The tabs as the fake main process holds them once a test has started (or switched one). */
let shown: { deadlines: boolean; papers: boolean } | null
const tabs = (): { deadlines: boolean; papers: boolean } =>
  (shown ??= { deadlines: extras, papers: extras || papersOnly })
let invoke: ReturnType<typeof vi.fn>

beforeEach(() => {
  extras = false
  papersOnly = false
  shown = null
  invoke = vi.fn(async (channel: string, req: unknown) => {
    switch (channel) {
      case 'setup:status':
        return { show: false, sessionId: null }
      case 'firstrun:get':
        return { tour: false, ...tabs() }
      case 'firstrun:set-tab': {
        const r = req as { tab: 'deadlines' | 'papers'; on: boolean }
        shown = { ...tabs(), [r.tab]: r.on }
        return { tour: false, ...shown }
      }
      case 'sessions:list':
        return [lesson]
      case 'sessions:colours':
        return {}
      case 'claude:status':
        return { status: { installed: true, loggedIn: true }, message: null }
      case 'lesson-options:defaults':
        return { model: 'sonnet', effort: 'high' }
      case 'deadlines:list':
        return [
          {
            key: 'own:1',
            title: 'Physics IA draft',
            due: '2999-01-01',
            source: 'own',
            ownId: 1,
            uid: null,
            subject: null
          }
        ]
      case 'inbox:list':
        return {
          items: [
            {
              id: 2,
              folder: '/in',
              kind: 'pdf',
              subjectId: null,
              status: 'new',
              createdAt: 0,
              files: [{ path: '/in/May 2024 P1.pdf', upload: null, addedAt: 3 }]
            }
          ],
          pending: [],
          newCount: 1,
          papers: []
        }
      case 'review:status':
        return { count: 0, minutes: 0 }
      default:
        return undefined
    }
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
})

describe('Deadlines and Papers as extras', () => {
  it('with the extras off: no Deadlines or Papers tab, ⌘2 and ⌘4 do nothing, no Next due line', async () => {
    render(<App />)
    await screen.findByRole('button', { name: 'Learn' }, { timeout: 4000 })
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('firstrun:get', undefined), {
      timeout: 4000
    })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Deadlines' })).toBeNull())
    expect(screen.queryByRole('button', { name: 'Papers' })).toBeNull()
    await settle()
    fireEvent.keyDown(window, { key: '2', metaKey: true })
    fireEvent.keyDown(window, { key: '4', metaKey: true })
    expect(screen.queryByRole('heading', { name: 'Deadlines' })).toBeNull()
    expect(screen.queryByText('Deadlines screen')).toBeNull()
    expect(screen.getByLabelText('Lesson goal')).toBeTruthy()
    expect(screen.queryByText('Next due')).toBeNull()
    expect(screen.queryByText('Physics IA draft')).toBeNull()
  })

  it('with the extras on, ⌘2 opens Deadlines and the Next due line shows', async () => {
    extras = true
    render(<App />)
    // The next deadline waits in the corner panel.
    fireEvent.click(await screen.findByRole('button', { name: 'Your week' }, { timeout: 4000 }))
    expect(await screen.findByText('Next due', {}, { timeout: 4000 })).toBeTruthy()
    await settle()
    fireEvent.keyDown(window, { key: '2', metaKey: true })
    expect(await screen.findByText('Deadlines screen', {}, { timeout: 4000 })).toBeTruthy()
  })

  it('turning the extras off while Deadlines is open closes it and shows the start screen', async () => {
    extras = true
    render(<App />)
    await screen.findByRole('button', { name: 'Deadlines' }, { timeout: 4000 })
    await settle()
    fireEvent.keyDown(window, { key: '2', metaKey: true })
    fireEvent.click(
      await screen.findByRole('button', { name: 'Turn Deadlines off' }, { timeout: 4000 })
    )
    await waitFor(() => expect(screen.queryByText('Deadlines screen')).toBeNull(), {
      timeout: 4000
    })
    expect(screen.queryByRole('button', { name: 'Deadlines' })).toBeNull()
    expect(screen.getByLabelText('Lesson goal')).toBeTruthy()
  })
})

describe('each tab on its own', () => {
  it('with only Papers on: a Papers tab and ⌘4, no Deadlines tab, ⌘2 or Next due line', async () => {
    papersOnly = true
    render(<App />)
    expect(await screen.findByRole('button', { name: 'Papers' }, { timeout: 4000 })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Deadlines' })).toBeNull()
    await settle()
    fireEvent.keyDown(window, { key: '2', metaKey: true })
    expect(screen.queryByText('Deadlines screen')).toBeNull()
    expect(screen.queryByText('Next due')).toBeNull()
  })
})

describe('when the first-run answers cannot be read', () => {
  it('shows the extras and no tour, and logs why instead of dropping it silently', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const usual = invoke.getMockImplementation() as (channel: string, req: unknown) => unknown
    invoke.mockImplementation(async (channel: string, req: unknown) => {
      if (channel === 'firstrun:get') throw new Error('disk unreadable')
      return usual(channel, req)
    })
    try {
      render(<App />)
      expect(
        await screen.findByRole('button', { name: 'Deadlines' }, { timeout: 4000 })
      ).toBeTruthy()
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(warn).toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })
})

describe('the ? shortcut sheet', () => {
  const sheetText = async (): Promise<string> => {
    render(<App />)
    await screen.findByRole('button', { name: 'Learn' }, { timeout: 4000 })
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('firstrun:get', undefined), {
      timeout: 4000
    })
    fireEvent.keyDown(window, { key: '?' })
    const sheet = await screen.findByRole(
      'dialog',
      { name: /keyboard shortcuts/i },
      { timeout: 4000 }
    )
    return sheet.querySelector('table')?.textContent ?? ''
  }

  it('with the extras off, lists no ⌘2 Deadlines or ⌘4 Papers row', async () => {
    const text = await sheetText()
    expect(text).toContain('Start a new lesson')
    expect(text).not.toContain('Open Deadlines')
    expect(text).not.toContain('Open Papers')
    expect(text).not.toContain('⌘ 2')
    expect(text).not.toContain('⌘ 4')
  })

  it('with the extras on, lists them', async () => {
    extras = true
    const text = await sheetText()
    expect(text).toContain('Open Deadlines')
    expect(text).toContain('Open Papers')
  })
})

describe('leaving Deadlines when the extras go off', () => {
  it('goes to the start screen even when a lesson was open before Deadlines', async () => {
    extras = true
    render(<App />)
    fireEvent.click(
      (await screen.findAllByText('Where a line meets a plane', {}, { timeout: 4000 }))[0]
    )
    expect(await screen.findByText('Lesson screen')).toBeTruthy()
    await settle()
    fireEvent.keyDown(window, { key: '2', metaKey: true })
    fireEvent.click(
      await screen.findByRole('button', { name: 'Turn Deadlines off' }, { timeout: 4000 })
    )
    await waitFor(() => expect(screen.getByLabelText('Lesson goal')).toBeTruthy())
    expect(screen.queryByText('Lesson screen')).toBeNull()
    expect(screen.queryByText('Deadlines screen')).toBeNull()
  })

  it('does not bring Deadlines back when the extras are turned on again', async () => {
    extras = true
    render(<App />)
    await screen.findByRole('button', { name: 'Deadlines' }, { timeout: 4000 })
    await settle()
    fireEvent.keyDown(window, { key: '2', metaKey: true })
    fireEvent.click(
      await screen.findByRole('button', { name: 'Turn Deadlines off' }, { timeout: 4000 })
    )
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Deadlines' })).toBeNull())
    // Settings › General turns them on again.
    fireEvent.click(screen.getByRole('button', { name: /^Settings/ }))
    fireEvent.click(await screen.findByRole('switch', { name: 'Deadlines' }, { timeout: 4000 }))
    await waitFor(() =>
      expect(document.querySelector('button.rail-tab[aria-label="Deadlines"]')).toBeTruthy()
    )
    expect(screen.queryByText('Deadlines screen')).toBeNull()
  })
})

describe('paper actions in Settings', () => {
  const openInbox = async (): Promise<void> => {
    render(<App />)
    await screen.findByRole('button', { name: /Settings/ })
    await settle()
    fireEvent.keyDown(window, { key: '5', metaKey: true })
    fireEvent.click(await screen.findByRole('button', { name: /^Inbox/ }, { timeout: 4000 }))
    await screen.findByText('May 2024 P1.pdf', {}, { timeout: 4000 })
  }
  it('with the extras off, the Inbox offers no Add to past papers', async () => {
    await openInbox()
    expect(screen.queryByRole('button', { name: 'Add to past papers' })).toBeNull()
  })
  it('with the extras on, it does', async () => {
    extras = true
    await openInbox()
    expect(screen.getByRole('button', { name: 'Add to past papers' })).toBeTruthy()
  })
})

describe('Settings › General', () => {
  it('describes the switch in one flowing sentence, in English and in Russian', async () => {
    const view = (): JSX.Element => (
      <SettingsScreen section="general" onSection={() => undefined} inboxCount={0} inbox={null} />
    )
    render(view())
    expect(
      screen.getByText(
        'Shows the Deadlines tab: your coursework and exam dates, and the countdown to your exams.'
      )
    ).toBeTruthy()
    expect(
      screen.getByText('Shows the Papers tab, where papers are written for you, sat and marked.')
    ).toBeTruthy()
    cleanup()
    const ru = makeI18n('ru')
    render(<I18nextProvider i18n={ru}>{view()}</I18nextProvider>)
    expect(
      screen.getByText(
        'Показывает вкладку «Сроки»: даты Ваших работ и экзаменов и отсчёт дней до экзаменов.'
      )
    ).toBeTruthy()
    expect(
      screen.getByText(
        'Показывает вкладку «Работы», где для Вас составляют работы, а Вы их решаете и получаете проверку.'
      )
    ).toBeTruthy()
  })

  it('logs a switch change that could not be stored, instead of an unhandled rejection', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const setTab = vi.fn(async () => {
      throw new Error('disk full')
    })
    try {
      render(
        <FirstRunContext.Provider
          value={{
            deadlines: false,
            papers: false,
            boundaries: false,
            resume: true,
            corner: true,
            time: true,
            setTab,
            startTour: () => undefined
          }}
        >
          <ExtrasSetting />
        </FirstRunContext.Provider>
      )
      fireEvent.click(screen.getByRole('switch', { name: 'Papers' }))
      await waitFor(() => expect(warn).toHaveBeenCalled())
    } finally {
      warn.mockRestore()
    }
  })

  it('has a switch for each tab, and clicking one asks for that tab on', () => {
    const setTab = vi.fn(async () => undefined)
    render(
      <FirstRunContext.Provider
        value={{
          deadlines: false,
          papers: true,
          boundaries: false,
          resume: true,
          corner: true,
          time: true,
          setTab,
          startTour: () => undefined
        }}
      >
        <SettingsScreen section="general" onSection={() => undefined} inboxCount={0} inbox={null} />
      </FirstRunContext.Provider>
    )
    const sw = screen.getByRole('switch', { name: 'Deadlines' }) as HTMLInputElement
    expect(sw.checked).toBe(false)
    expect((screen.getByRole('switch', { name: 'Papers' }) as HTMLInputElement).checked).toBe(true)
    fireEvent.click(sw)
    expect(setTab).toHaveBeenCalledWith('deadlines', true)
    // With Deadlines off, Settings lists no Deadlines section.
    expect(screen.queryByRole('button', { name: 'Deadlines' })).toBeNull()
    // The start screen's parts have their own switches, on until switched off.
    const mark = screen.getByRole('switch', { name: 'Your week' }) as HTMLInputElement
    expect(mark.checked).toBe(true)
    fireEvent.click(mark)
    expect(setTab).toHaveBeenCalledWith('corner', false)
  })
})
