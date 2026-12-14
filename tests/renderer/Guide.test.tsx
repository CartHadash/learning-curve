// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Guide } from '../../src/renderer/src/guide/Guide'
import { HOW } from '../../src/renderer/src/guide/pages'
import { AiContext } from '../../src/renderer/src/ai/AiContext'
import type { AiView, ProviderView } from '../../src/core/ai/providers'
import type { ProviderId } from '../../src/core/ai/catalogue'
import ruGuide from '../../src/shared/locales/ru/guide.json'

afterEach(cleanup)

const INFO = {
  dataDir: '~/Library/Application Support/Learning Curve',
  claudeDir: '~/.claude',
  codexDir: '~/Library/Application Support/Learning Curve/codex'
}
let invoke: ReturnType<typeof vi.fn>

beforeEach(() => {
  invoke = vi.fn(async (channel: string) => (channel === 'app:privacy-info' ? INFO : undefined))
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
})

const view = (address: string | null): ProviderView => ({
  address,
  models: { quick: '', standard: '', careful: '' },
  defaults: { quick: '', standard: '', careful: '' },
  key: null,
  missing: []
})

const ai = (active: ProviderId, address: string | null = null): AiView =>
  ({
    active,
    chosen: active,
    added: [active],
    keychain: true,
    providers: { [active]: view(address) }
  }) as unknown as AiView

async function privacy(ctx: AiView | null = null): Promise<HTMLElement> {
  render(
    <AiContext.Provider value={ctx}>
      <Guide />
    </AiContext.Provider>
  )
  fireEvent.click(screen.getByRole('tab', { name: 'Your data and privacy' }))
  const panel = screen.getByRole('tabpanel', { name: 'Your data and privacy' })
  await waitFor(() => expect(invoke).toHaveBeenCalledWith('app:privacy-info', undefined))
  return panel
}

const TITLES = [
  'Lessons',
  'Your graph',
  'Reviews',
  'Flashcards',
  'The start screen',
  'Deadlines and Papers',
  'Choosing the AI',
  'Keyboard'
]

describe('Guide', () => {
  it('How it works lists every part', () => {
    render(<Guide />)
    const panel = screen.getByRole('tabpanel', { name: 'How it works' })
    const headings = within(panel).getAllByRole('heading', { level: 2 })
    expect(headings.map((h) => h.textContent)).toEqual(TITLES)
    expect(HOW).toHaveLength(TITLES.length)
    // Each part has its paragraph under its heading.
    for (const h of headings) expect(h.nextElementSibling?.tagName).toBe('P')
  })

  it('the tabs move with the arrow keys', () => {
    render(<Guide />)
    const list = screen.getByRole('tablist', { name: 'Guide pages' })
    const how = within(list).getByRole('tab', { name: 'How it works' })
    const priv = within(list).getByRole('tab', { name: 'Your data and privacy' })
    expect(how.getAttribute('aria-selected')).toBe('true')
    expect(priv.tabIndex).toBe(-1)
    how.focus()
    fireEvent.keyDown(how, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(priv)
    expect(priv.getAttribute('aria-selected')).toBe('true')
    expect(priv.tabIndex).toBe(0)
    fireEvent.keyDown(priv, { key: 'Home' })
    expect(document.activeElement).toBe(how)
    fireEvent.keyDown(how, { key: 'End' })
    expect(document.activeElement).toBe(priv)
    fireEvent.keyDown(priv, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(how)
    const panel = screen.getByRole('tabpanel')
    expect(panel.getAttribute('aria-labelledby')).toBe(how.id)
  })

  it('shows where the data is and opens it', async () => {
    const panel = await privacy()
    expect(await within(panel).findByText(INFO.dataDir)).toBeTruthy()
    fireEvent.click(within(panel).getByRole('button', { name: 'Show in Finder' }))
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('app:show-data', undefined))
  })

  it('says so when Finder can’t open the folder', async () => {
    invoke.mockImplementation(async (channel: string) => {
      if (channel === 'app:privacy-info') return INFO
      throw new Error(
        "Error invoking remote method 'app:show-data': Error: Finder couldn’t open the folder."
      )
    })
    const panel = await privacy()
    fireEvent.click(await within(panel).findByRole('button', { name: 'Show in Finder' }))
    expect((await within(panel).findByRole('alert')).textContent).toBe(
      'Finder couldn’t open the folder.'
    )
  })

  it('names the route of the provider in use', async () => {
    let panel = await privacy(null)
    await within(panel).findByText(INFO.dataDir)
    expect(panel.textContent).toContain('through Claude Code on your Claude sign-in')
    expect(panel.textContent).toContain('in ~/.claude.')
    cleanup()

    panel = await privacy(ai('chatgpt-sub'))
    await within(panel).findByText(INFO.dataDir)
    expect(panel.textContent).toContain('through OpenAI’s Codex')
    expect(panel.textContent).toContain(`(${INFO.codexDir})`)
    expect(panel.textContent).not.toContain('~/.codex')
    cleanup()

    panel = await privacy(ai('openai'))
    expect(panel.textContent).toContain('straight to OpenAI at api.openai.com')
    expect(panel.textContent).toContain('now OpenAI,')
    cleanup()

    panel = await privacy(ai('local', 'http://localhost:11434/v1'))
    expect(panel.textContent).toContain('localhost:11434')
    expect(panel.textContent).toContain('doesn’t leave your computer')
  })

  it('lists every use, Telegram, Toddle and Nothing else', async () => {
    const panel = await privacy()
    const headings = within(panel).getAllByRole('heading', { level: 2 })
    expect(headings.map((h) => h.textContent)).toEqual([
      'Where your data lives',
      'What goes to the AI',
      'Keys and private links',
      'Telegram',
      'Toddle',
      'Nothing else'
    ])
    const uses = within(panel).getAllByRole('listitem')
    expect(uses).toHaveLength(5)
    expect(uses[0].textContent).toMatch(/^in lessons, practice and reviews/)
    expect(uses[4].textContent).toMatch(/^in setup/)
    expect(panel.textContent).toContain('Flashcards send nothing.')
    expect(panel.textContent).toContain('Start fresh keeps it')
  })

  it('an unreadable folder still shows the page', async () => {
    invoke.mockRejectedValue(new Error('no'))
    const panel = await privacy()
    expect(await within(panel).findByText('The folder’s location couldn’t be read.')).toBeTruthy()
    expect(within(panel).queryByRole('button', { name: 'Show in Finder' })).toBeNull()
    expect(within(panel).getAllByRole('heading', { level: 2 })).toHaveLength(6)
    // The route still shows, without a folder it couldn't name.
    expect(panel.textContent).toContain('through Claude Code on your Claude sign-in.')
    expect(panel.textContent).not.toContain('()')
  })

  it('no em dash on either page', async () => {
    const panel = await privacy()
    await within(panel).findByText(INFO.dataDir)
    expect(panel.textContent).not.toContain('—')
    fireEvent.click(screen.getByRole('tab', { name: 'How it works' }))
    expect(screen.getByRole('tabpanel').textContent).not.toContain('—')
  })

  it('says everything that is sent, as the code sends it (final review)', async () => {
    const panel = await privacy()
    await within(panel).findByText(INFO.dataDir)
    const uses = within(panel)
      .getAllByRole('listitem')
      .map((li) => li.textContent)
    // A file added to the graph goes whole (graph-extractor addFile).
    expect(uses[1]).toContain('the whole text of any file you add to your graph')
    // Typed answers and his own description of a paper (paper-marker, paper-writer).
    expect(uses[3]).toContain('your answers, typed or photographed')
    expect(uses[3]).toContain('your description of a paper it writes for you')
    const text = panel.textContent ?? ''
    expect(text).toContain(
      'leaves this Mac only when a lesson, your graph, a paper or setup uses it'
    )
    expect(text).toContain('may send their own usage and error reports to Anthropic and OpenAI')
    // Telegram takes photos and PDFs; the brief carries the plan and the exam countdown.
    expect(text).toContain('saves the photos and PDFs you send it')
    expect(text).toContain('the plan for the day and the days left to your exams')
    // The ChatGPT sign-in is Codex's own file, not under "stored encrypted".
    expect(text).toContain('Codex keeps your ChatGPT sign-in in its own file')
    expect(text).not.toContain('Your ChatGPT sign-in lives')
  })

  it('a local model on another computer is not called this Mac', async () => {
    const panel = await privacy(ai('local', 'http://192.168.1.5:11434/v1'))
    await within(panel).findByText(INFO.dataDir)
    const intro = within(panel).getByText(/^Learning Curve uses one AI at a time/)
    expect(intro.textContent).toContain('now a model on another computer,')
    expect(panel.textContent).toContain(
      'It goes straight to a model on another computer at 192.168.1.5:11434, and nowhere else.'
    )
    expect(panel.textContent).not.toContain('this Mac (')
  })

  it('the Russian page says the app sends, and calls papers работы', () => {
    const p = ruGuide.privacy
    expect(p.ai.intro).toContain('Приложение отправляет ему только то')
    // Papers are «работы» (glossary); real IB exams stay «экзамены».
    for (const line of [p.where.body, p.where.outside, p.ai.uses.papers, p.nothing.body])
      expect(line).not.toContain('экзамен')
  })
})
