// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { guardDrops } from '../../src/renderer/src/app/drop-guard'

const fire = (target: EventTarget, type: 'dragover' | 'drop'): Event => {
  const e = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(e, 'dataTransfer', { value: { dropEffect: 'copy' } })
  target.dispatchEvent(e)
  return e
}

describe('guardDrops', () => {
  let stop: () => void = () => undefined
  afterEach(() => {
    stop()
    document.body.innerHTML = ''
  })

  it('a file dropped outside a drop zone does nothing', () => {
    stop = guardDrops(window)
    const over = fire(document.body, 'dragover')
    expect(over.defaultPrevented).toBe(true)
    expect(
      (over as unknown as { dataTransfer: { dropEffect: string } }).dataTransfer.dropEffect
    ).toBe('none')
    expect(fire(document.body, 'drop').defaultPrevented).toBe(true)
  })

  it('leaves a drop zone that takes the file alone', () => {
    stop = guardDrops(window)
    const zone = document.createElement('div')
    document.body.append(zone)
    zone.addEventListener('dragover', (e) => e.preventDefault())
    const over = fire(zone, 'dragover')
    expect(
      (over as unknown as { dataTransfer: { dropEffect: string } }).dataTransfer.dropEffect
    ).toBe('copy')
  })
})
