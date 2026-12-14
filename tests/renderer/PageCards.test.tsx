// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { PageCards } from '../../src/renderer/src/lesson/PageCards'
import { SourceStrip } from '../../src/renderer/src/lesson/SourceStrip'
import type { LessonSource, PageRef } from '../../src/core/types'

afterEach(cleanup)

const ref = (page: number, over: Partial<PageRef> = {}): PageRef => ({
  id: page,
  sessionId: 's',
  messageSeq: 3,
  fileId: 7,
  name: 'Hodder CS.pdf',
  page,
  kind: 'read',
  ...over
})

describe('PageCards', () => {
  it('shows each page the teacher used as a small picture with its file and page', () => {
    render(<PageCards refs={[ref(189), ref(190)]} onOpenFile={() => undefined} />)
    const img = screen.getByAltText('Hodder CS.pdf, page 189') as HTMLImageElement
    expect(img.getAttribute('src')).toBe('lc-page://file-7/189')
    expect(screen.getByText(/p\. 190/)).toBeTruthy()
  })

  it('a page of a code file is a card with its type, not a picture, and opens the file', () => {
    const onOpenFile = vi.fn()
    render(<PageCards refs={[ref(2, { fileId: 9, name: 'loops.py' })]} onOpenFile={onOpenFile} />)
    expect(document.querySelector('img')).toBeNull()
    expect(screen.getByText('PY')).toBeTruthy()
    expect(screen.getByText('part 2')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /loops\.py, part 2/ }))
    expect(onOpenFile).toHaveBeenCalledWith(9)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens a page large, and the whole file in Preview from there; Esc closes it', () => {
    const onOpenFile = vi.fn()
    render(<PageCards refs={[ref(189)]} onOpenFile={onOpenFile} />)
    fireEvent.click(screen.getByRole('button', { name: /Hodder CS\.pdf, page 189/ }))
    const big = screen.getByRole('dialog')
    expect(big.querySelector('img')?.getAttribute('src')).toBe('lc-page://file-7/189?size=large')
    fireEvent.click(screen.getByRole('button', { name: /open in preview/i }))
    expect(onOpenFile).toHaveBeenCalledWith(7)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('leaves out pages of files no longer in his library', () => {
    const { container } = render(
      <PageCards refs={[ref(3, { name: null })]} onOpenFile={() => undefined} />
    )
    expect(container.innerHTML).toBe('')
  })
})

describe('SourceStrip', () => {
  const sources: LessonSource[] = [
    { fileId: 7, name: 'Hodder CS.pdf', path: '/x/Hodder CS.pdf', pages: 564, status: 'indexed' },
    { fileId: 9, name: 'Scan.pdf', path: '/x/Scan.pdf', pages: null, status: 'error' }
  ]

  it('lists the lesson files, and adds or removes them', () => {
    const onAdd = vi.fn()
    const onRemove = vi.fn()
    render(
      <SourceStrip sources={sources} onAdd={onAdd} onRemove={onRemove} onOpen={() => undefined} />
    )
    expect(screen.getByText('Hodder CS.pdf')).toBeTruthy()
    expect(screen.getByText(/couldn.t be read/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /remove Hodder CS\.pdf/i }))
    expect(onRemove).toHaveBeenCalledWith(7)
    fireEvent.click(screen.getByRole('button', { name: /attach a file/i }))
    expect(onAdd).toHaveBeenCalled()
  })
})

describe('SourceStrip: errors', () => {
  it('says why a file could not be read', () => {
    render(
      <SourceStrip
        sources={[
          {
            fileId: 3,
            name: 'dump.txt',
            path: '/x/dump.txt',
            pages: null,
            status: 'error',
            error: 'This file is too big to read (over 2 MB).'
          }
        ]}
        onAdd={() => undefined}
        onRemove={() => undefined}
        onOpen={() => undefined}
      />
    )
    expect(screen.getByText(/too big to read/)).toBeTruthy()
  })
})
