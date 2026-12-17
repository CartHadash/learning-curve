// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { useSession } from '../../src/renderer/src/lesson/useSession'

afterEach(cleanup)

/** The bridge, with `turn:*` calls refused with `refusal` as Electron words it. */
let refusal: string
beforeEach(() => {
  refusal = ''
  ;(window as unknown as { lc: unknown }).lc = {
    invoke: vi.fn(async (channel: string) => {
      if (channel === 'sessions:get') return null
      if (channel.startsWith('turn:'))
        throw new Error(`Error invoking remote method '${channel}': Error: ${refusal}`)
      return undefined
    }),
    on: vi.fn(() => () => undefined)
  }
})

describe('useSession: refusals that only mean it already happened (review 2026-12-17)', () => {
  it('a second Retry is not shown as a failure', async () => {
    refusal = 'There is nothing to retry.'
    const { result } = renderHook(() => useSession('s1'))
    await act(async () => {
      await result.current.retry()
    })
    expect(result.current.error).toBeNull()
  })

  it('an answer to a check that was already replaced is not shown as a failure, and reports false', async () => {
    refusal = 'That question is no longer waiting for an answer.'
    const { result } = renderHook(() => useSession('s1'))
    let ok: boolean | undefined
    await act(async () => {
      ok = await result.current.answer('c1', { choiceIndex: 0 })
    })
    expect(ok).toBe(false)
    expect(result.current.error).toBeNull()
  })

  it('any other refusal still shows', async () => {
    refusal = 'Claude is still answering.'
    const { result } = renderHook(() => useSession('s1'))
    await act(async () => {
      await result.current.answer('c1', { choiceIndex: 0 })
    })
    await waitFor(() => expect(result.current.error).toBe('Claude is still answering.'))
  })
})
