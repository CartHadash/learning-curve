// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { onSchemeChange } from '../../src/renderer/src/styles/scheme'

afterEach(() => vi.unstubAllGlobals())

describe('onSchemeChange', () => {
  it('calls back when the colour scheme changes and stops after unsubscribe', () => {
    const target = new EventTarget()
    const asked: string[] = []
    vi.stubGlobal('matchMedia', (q: string) => {
      asked.push(q)
      return {
        matches: false,
        addEventListener: target.addEventListener.bind(target),
        removeEventListener: target.removeEventListener.bind(target)
      }
    })
    const cb = vi.fn()
    const off = onSchemeChange(cb)
    expect(asked).toEqual(['(prefers-color-scheme: dark)'])
    target.dispatchEvent(new Event('change'))
    expect(cb).toHaveBeenCalledTimes(1)
    off()
    target.dispatchEvent(new Event('change'))
    expect(cb).toHaveBeenCalledTimes(1)
  })

  it('does nothing when matchMedia is missing', () => {
    vi.stubGlobal('matchMedia', undefined)
    expect(() => onSchemeChange(() => undefined)()).not.toThrow()
  })
})
