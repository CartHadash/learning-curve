// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NewSessionForm } from '../../src/renderer/src/components/NewSessionForm'
import { clearDraft } from '../../src/renderer/src/components/new-chat-draft'
import { RunSetupContext } from '../../src/renderer/src/setup/rerun'
import type { ProfileView } from '../../src/shared/ipc'
import type { Session } from '../../src/core/types'

// Made-up data only.
const rerun = { id: 'setup-2', kind: 'setup', title: 'Getting to know you' } as Session
let profile: ProfileView
let invoke: ReturnType<typeof vi.fn>

const skipped = (subjects: ProfileView['subjects'] = []): ProfileView => ({
  origin: 'skipped',
  programmeKind: null,
  ib: false,
  subjects,
  examDate: null,
  persona: null
})

afterEach(cleanup)
beforeEach(() => {
  clearDraft()
  profile = skipped()
  invoke = vi.fn(async (channel: string) => {
    switch (channel) {
      case 'profile:get':
        return profile
      case 'setup:rerun':
        return rerun
      case 'lesson-options:defaults':
        return { model: 'sonnet', effort: 'high' }
      default:
        return undefined
    }
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
})

const settle = async (): Promise<void> => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

const renderHome = async (open = vi.fn()): Promise<typeof open> => {
  render(
    <RunSetupContext.Provider value={open}>
      <NewSessionForm onCreate={async () => undefined} />
    </RunSetupContext.Provider>
  )
  await settle()
  return open
}

describe('the setup line on the start screen', () => {
  it('the start screen offers setup after a skip with no subjects', async () => {
    const open = await renderHome()
    const line = screen.getByRole('button', { name: 'Tell me what you study' })
    // A quiet link, not a card or a banner.
    expect(line.className).toContain('link-button')
    await act(async () => {
      fireEvent.click(line)
    })
    await settle()
    expect(invoke).toHaveBeenCalledWith('setup:rerun', undefined)
    expect(open).toHaveBeenCalledWith(rerun)
  })

  it('the line is gone once there is a subject', async () => {
    profile = skipped([{ name: 'Chemistry', level: 'A2', subjectId: 'c', colour: '#2f7d4f' }])
    await renderHome()
    expect(screen.queryByRole('button', { name: 'Tell me what you study' })).toBeNull()
    cleanup()
    // Nor does it show for someone who finished setup, or an install from before it.
    for (const origin of ['setup', 'existing'] as const) {
      profile = { ...skipped(), origin }
      await renderHome()
      expect(screen.queryByRole('button', { name: 'Tell me what you study' })).toBeNull()
      cleanup()
    }
  })
})
