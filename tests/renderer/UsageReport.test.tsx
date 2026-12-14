// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { YourData } from '../../src/renderer/src/library/YourData'
import type { UsageReport } from '../../src/core/usage/report'

afterEach(cleanup)

const REPORT: UsageReport = {
  app: '1.4.0',
  macos: '26.1',
  language: 'en',
  programmeKind: 'a-level',
  subjects: 3,
  setup: { minutes: 4.5, ended: 'done' },
  byJob: [
    {
      job: 'lesson',
      runs: 12,
      input: 3400,
      cacheRead: 98000,
      cacheWrite: 7000,
      output: 5100,
      ms: 64000
    },
    { job: 'setup', runs: 4, input: 800, cacheRead: 12000, cacheWrite: 900, output: 700, ms: 9000 }
  ],
  byLesson: [
    { lesson: 1, runs: 7, input: 2000, cacheRead: 60000, cacheWrite: 4000, output: 3000 },
    { lesson: 2, runs: 5, input: 1400, cacheRead: 38000, cacheWrite: 3000, output: 2100 }
  ],
  byWeek: [
    {
      week: '2026-W49',
      input: 4200,
      cacheRead: 110000,
      cacheWrite: 7900,
      output: 5800,
      weekPercentMax: 37
    }
  ],
  features: {
    'lesson-started': 2,
    'practice-started': 1,
    'review-started': 0,
    'flashcards-started': 0,
    'code-check': 6,
    'paper-written': 0,
    'paper-marked': 0,
    'file-attached': 1
  }
}

describe('UsageReport', () => {
  it('shows what the file will contain and saves it', async () => {
    const invoke = vi.fn(async (channel: string) => {
      if (channel === 'app:data-info') return { dir: '/Users/x/Library/LC', bytes: 1_000_000 }
      if (channel === 'usage:report') return REPORT
      if (channel === 'usage:save') return '/Users/x/Documents/learning-curve-usage-2026-12-05.json'
      return undefined
    })
    ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
    render(<YourData />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show the report' }))

    // One sentence on what it is for, and that it holds only numbers.
    expect(await screen.findByText(/only numbers/)).toBeTruthy()
    // The facts.
    const facts = screen.getByRole('table', { name: 'About this Mac and setup' })
    for (const v of ['1.4.0', '26.1', 'en', 'a-level', '3', '4.5', 'done'])
      expect(within(facts).getByText(v)).toBeTruthy()
    // Three tables, lessons by number.
    const byJob = screen.getByRole('table', { name: 'By job' })
    expect(within(byJob).getByText('lesson')).toBeTruthy()
    expect(within(byJob).getByText('98,000')).toBeTruthy()
    const byLesson = screen.getByRole('table', { name: 'By lesson' })
    expect(within(byLesson).getByText('2')).toBeTruthy()
    const byWeek = screen.getByRole('table', { name: 'By week' })
    expect(within(byWeek).getByText('2026-W49')).toBeTruthy()
    expect(within(byWeek).getByText('37%')).toBeTruthy()
    // The counters.
    const counters = screen.getByRole('table', { name: 'Features used' })
    expect(within(counters).getByText('Code checks run')).toBeTruthy()
    expect(within(counters).getByText('6')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Save report…' }))
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('usage:save', undefined))
    expect(await screen.findByText(/learning-curve-usage-2026-12-05\.json/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '← Your data' }))
    expect(await screen.findByRole('button', { name: 'Show the report' })).toBeTruthy()
  })
})
