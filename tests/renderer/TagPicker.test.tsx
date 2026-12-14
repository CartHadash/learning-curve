// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TagPicker } from '../../src/renderer/src/subjects/TagPicker'
import { TagChips } from '../../src/renderer/src/subjects/TagChips'
import { subjectsList } from './subjects-fixtures'

afterEach(cleanup)

let invoke: ReturnType<typeof vi.fn>
let tags: unknown[]
beforeEach(() => {
  tags = [
    { sessionId: 's1', subjectId: 'math-aa-hl', topicId: 'g_plane', confirmed: false, by: 'claude' }
  ]
  invoke = vi.fn(async (channel: string, req: Record<string, unknown>) => {
    switch (channel) {
      case 'subjects:list':
        return subjectsList()
      case 'tags:get':
        return tags
      case 'tags:confirm':
        tags = tags.map((t) => ({ ...(t as object), confirmed: true }))
        return tags
      case 'tracks:add':
        return {
          id: 'track_1',
          name: req.name,
          short: req.name,
          level: 'track',
          colour: '#94A3B8',
          pdfName: null,
          grading: 'numeric',
          position: 9,
          draft: false,
          track: true
        }
      case 'tags:set':
        return []
      default:
        return undefined
    }
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: vi.fn(() => () => undefined) }
})

describe('TagPicker', () => {
  it('saves the chosen topics', async () => {
    const onSaved = vi.fn()
    render(
      <TagPicker
        sessionId="s1"
        subjects={subjectsList()}
        current={[]}
        onSaved={onSaved}
        onCancel={vi.fn()}
      />
    )
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'math-aa-hl' } })
    fireEvent.click(screen.getByLabelText('Planes & intersections'))
    fireEvent.click(screen.getByRole('button', { name: 'Save tags' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(invoke).toHaveBeenCalledWith('tags:set', {
      sessionId: 's1',
      tags: [{ subjectId: 'math-aa-hl', topicId: 'g_plane' }]
    })
  })

  it('saves a learning track by name', async () => {
    const onSaved = vi.fn()
    render(
      <TagPicker
        sessionId="s1"
        subjects={subjectsList()}
        current={[]}
        onSaved={onSaved}
        onCancel={vi.fn()}
      />
    )
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'new-track' } })
    fireEvent.change(screen.getByLabelText('Learning track'), { target: { value: 'Guitar' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save tags' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(invoke).toHaveBeenCalledWith('tracks:add', { name: 'Guitar' })
    expect(invoke).toHaveBeenCalledWith('tags:set', {
      sessionId: 's1',
      tags: [{ subjectId: 'track_1', topicId: null }]
    })
  })
})

describe('TagChips', () => {
  it('shows suggested tags and confirms them with one click', async () => {
    render(<TagChips sessionId="s1" />)
    expect(await screen.findByText('Planes & intersections')).toBeTruthy()
    expect(screen.getByText(/suggested/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull())
    expect(invoke).toHaveBeenCalledWith('tags:confirm', { sessionId: 's1' })
  })
  it('shows a new learning track by its name once saved', async () => {
    let list = subjectsList()
    invoke.mockImplementation(async (channel: string) => {
      if (channel === 'subjects:list') return list
      if (channel === 'tags:get') return []
      if (channel === 'tracks:add') {
        list = [
          ...list,
          {
            id: 'track_1',
            name: 'Guitar',
            short: 'Guitar',
            level: 'track',
            colour: '#94A3B8',
            pdfName: null,
            grading: 'numeric',
            position: 9,
            draft: false,
            track: true,
            topics: []
          }
        ]
        return list[list.length - 1]
      }
      if (channel === 'tags:set')
        return [
          { sessionId: 's1', subjectId: 'track_1', topicId: null, confirmed: true, by: 'him' }
        ]
      return undefined
    })
    render(<TagChips sessionId="s1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Tag' }))
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'new-track' } })
    fireEvent.change(screen.getByLabelText('Learning track'), { target: { value: 'Guitar' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save tags' }))
    expect(await screen.findByText('Guitar')).toBeTruthy()
  })
})
