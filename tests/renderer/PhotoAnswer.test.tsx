// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { CheckCard } from '../../src/renderer/src/lesson/CheckCard'
import { photoUrl } from '../../src/renderer/src/lesson/photos'
import type { Check } from '../../src/core/types'

afterEach(cleanup)

const math: Check = {
  id: 'c1',
  sessionId: 's',
  messageSeq: 2,
  kind: 'math',
  prompt: 'Differentiate $x^2\\sin x$.',
  expectedLatex: '2x\\sin x + x^2\\cos x',
  createdAt: ''
}

let invoke: ReturnType<typeof vi.fn>
beforeEach(() => {
  let n = 0
  invoke = vi.fn(async (channel: string) => {
    if (channel === 'uploads:save') return { path: `/data/uploads/2026-11/p${++n}.jpg` }
    return undefined
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on: () => () => undefined }
})

const photo = (name = 'IMG_1.HEIC'): File => new File([new Uint8Array([1, 2, 3])], name)

describe('photos of working', () => {
  it('turns a saved photo path into its lc-photo address', () => {
    expect(photoUrl('/data/uploads/2026-11/p1.jpg')).toBe('lc-photo://upload/2026-11/p1.jpg')
  })

  it('lets a photo be the whole answer to a maths check', async () => {
    const onSubmit = vi.fn()
    render(<CheckCard check={math} onSubmit={onSubmit} />)
    const submit = screen.getByRole('button', { name: /submit/i }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)

    fireEvent.change(screen.getByLabelText(/add a photo of your working/i), {
      target: { files: [photo()] }
    })
    const thumb = (await screen.findByAltText('Photo 1 of your working')) as HTMLImageElement
    expect(thumb.getAttribute('src')).toBe('lc-photo://upload/2026-11/p1.jpg')
    expect(invoke).toHaveBeenCalledWith('uploads:save', {
      name: 'IMG_1.HEIC',
      bytes: expect.any(Uint8Array)
    })
    await waitFor(() => expect(submit.disabled).toBe(false))
    fireEvent.click(submit)
    expect(onSubmit).toHaveBeenCalledWith({ photoPaths: ['/data/uploads/2026-11/p1.jpg'] })
  })

  it('takes a pasted photo too, and can remove one', async () => {
    render(<CheckCard check={math} onSubmit={vi.fn()} />)
    const card = document.querySelector('.check-card')!
    fireEvent.paste(card, {
      clipboardData: { files: [photo('pasted.png')], getData: () => '' }
    })
    await screen.findByAltText('Photo 1 of your working')
    fireEvent.click(screen.getByRole('button', { name: /remove photo 1/i }))
    expect(screen.queryByAltText('Photo 1 of your working')).toBeNull()
  })

  it('takes up to ten photos by drop, says plainly when more are added, and sends all ten', async () => {
    const onSubmit = vi.fn()
    render(<CheckCard check={math} onSubmit={onSubmit} />)
    expect(screen.getByText('or drop one here')).toBeTruthy()
    const card = document.querySelector('.check-card')!
    const many = Array.from({ length: 12 }, (_, i) => photo(`IMG_${i}.jpg`))
    fireEvent.drop(card, { dataTransfer: { files: many } })
    await screen.findByAltText('Photo 10 of your working')
    expect(screen.queryByAltText('Photo 11 of your working')).toBeNull()
    expect(screen.getByRole('alert').textContent).toBe(
      'Up to 10 photos fit in one answer, so the rest were left out.'
    )
    expect(screen.getByText('10 of 10')).toBeTruthy()
    // Full: no button to add more, and another drop adds nothing.
    expect(screen.queryByLabelText(/add a photo of your working/i)).toBeNull()
    fireEvent.drop(card, { dataTransfer: { files: [photo('one-more.jpg')] } })
    expect(invoke.mock.calls.filter(([c]) => c === 'uploads:save')).toHaveLength(10)
    const submit = screen.getByRole('button', { name: /submit/i }) as HTMLButtonElement
    await waitFor(() => expect(submit.disabled).toBe(false))
    fireEvent.click(submit)
    expect(onSubmit.mock.calls[0][0].photoPaths).toHaveLength(10)
  })

  it('shows the photos on the answered card', () => {
    render(
      <CheckCard
        check={{
          ...math,
          answer: { photoPaths: ['/data/uploads/2026-11/p1.jpg'] },
          verdict: 'judge'
        }}
        onSubmit={vi.fn()}
      />
    )
    expect(screen.getByAltText('Photo 1 of your working').getAttribute('src')).toBe(
      'lc-photo://upload/2026-11/p1.jpg'
    )
  })
})
