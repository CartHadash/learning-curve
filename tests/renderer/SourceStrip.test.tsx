// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { SourceStrip } from '../../src/renderer/src/lesson/SourceStrip'
import { middleCut } from '../../src/renderer/src/lesson/middleCut'
import type { LessonSource } from '../../src/core/types'

afterEach(cleanup)

const file: LessonSource = {
  fileId: 4,
  name: 'Vectors.pdf',
  path: '/lib/Vectors.pdf',
  pages: 12,
  status: 'indexed'
}

describe('SourceStrip', () => {
  it('adds a file to the graph and says how it went', async () => {
    const onAddToGraph = vi.fn(async () => '8 ideas added to your graph.')
    render(
      <SourceStrip
        sources={[file]}
        onAdd={vi.fn()}
        onRemove={vi.fn()}
        onOpen={vi.fn()}
        onAddToGraph={onAddToGraph}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: /add vectors\.pdf to your graph/i }))
    expect(onAddToGraph).toHaveBeenCalledWith(4)
    expect(await screen.findByText('8 ideas added to your graph.')).toBeTruthy()
  })

  it('offers no graph button for a file that is not read yet', () => {
    render(
      <SourceStrip
        sources={[{ ...file, status: 'pending' }]}
        onAdd={vi.fn()}
        onRemove={vi.fn()}
        onOpen={vi.fn()}
        onAddToGraph={vi.fn()}
      />
    )
    expect(screen.queryByRole('button', { name: /to your graph/i })).toBeNull()
  })

  it('brings the graph button back when adding failed', async () => {
    const onAddToGraph = vi.fn(async () => {
      throw new Error('Claude is busy.')
    })
    render(
      <SourceStrip
        sources={[file]}
        onAdd={vi.fn()}
        onRemove={vi.fn()}
        onOpen={vi.fn()}
        onAddToGraph={onAddToGraph}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: /add vectors\.pdf to your graph/i }))
    expect(await screen.findByText('Claude is busy.')).toBeTruthy()
    expect(screen.getByRole('button', { name: /add vectors\.pdf to your graph/i })).toBeTruthy()
  })
})

describe('middleCut', () => {
  it('keeps short names and cuts long ones in the middle, keeping the ending', () => {
    expect(middleCut('vectors.pdf')).toBe('vectors.pdf')
    const cut = middleCut('Mathematics_analysis_and_approaches_HL_paper_1_markscheme.pdf')
    expect(cut.length).toBeLessThanOrEqual(28)
    expect(cut.startsWith('Mathematics')).toBe(true)
    expect(cut.endsWith('markscheme.pdf')).toBe(true)
    expect(cut).toContain('…')
  })
})
