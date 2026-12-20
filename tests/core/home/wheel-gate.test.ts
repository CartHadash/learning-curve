import { describe, expect, it } from 'vitest'
import { createWheelGate, WHEEL_NOISE } from '../../../src/core/home/wheel-gate'

/** A macOS trackpad flick: deltas that grow for a moment, then decay (the momentum tail). */
function flick(
  gate: ReturnType<typeof createWheelGate>,
  from: number,
  opts: { peak?: number; ms?: number; decay?: number; sign?: 1 | -1 } = {}
): { steps: number; end: number } {
  const { peak = 40, ms = 16, decay = 0.94, sign = 1 } = opts
  let steps = 0
  let t = from
  // Fingers on: a short ramp up.
  for (const d of [8, 18, 30, peak]) {
    steps += Math.abs(gate.feed(sign * d, t))
    t += ms
  }
  // Fingers off: the tail decays until it drops under the noise floor.
  for (let d = peak; Math.round(d * decay) >= WHEEL_NOISE;) {
    d *= decay
    steps += Math.abs(gate.feed(sign * Math.round(d), t))
    t += ms
  }
  return { steps, end: t }
}

describe('createWheelGate', () => {
  it('the first event of a gesture steps once', () => {
    expect(createWheelGate().feed(40, 0)).toBe(1)
  })

  it('a 1 s momentum tail of decaying deltas steps once', () => {
    const gate = createWheelGate()
    let steps = 0
    steps += Math.abs(gate.feed(60, 0))
    // 62 events 16 ms apart, 60 px fading smoothly towards nothing.
    for (let i = 1; i <= 62; i++) steps += Math.abs(gate.feed(Math.round(60 * 0.95 ** i), i * 16))
    expect(steps).toBe(1)
  })

  it('a whole flick, ramp and tail, steps once', () => {
    expect(flick(createWheelGate(), 0).steps).toBe(1)
  })

  it('a new swipe 60 ms after a step, with deltas rising again, steps again', () => {
    const gate = createWheelGate()
    const first = flick(gate, 0)
    expect(first.steps).toBe(1)
    // The tail is still going (60 ms is no idle gap), then the second swipe ramps up.
    const second = flick(gate, first.end + 60)
    expect(second.steps).toBe(1)
  })

  it('a new swipe started inside the tail, before it has faded, steps again', () => {
    const gate = createWheelGate()
    expect(gate.feed(40, 0)).toBe(1)
    let t = 16
    // A fading tail 40 -> 6, then deltas rise again with no pause.
    let steps = 0
    for (const d of [34, 28, 22, 17, 13, 10, 8, 6, 6]) {
      steps += Math.abs(gate.feed(d, t))
      t += 16
    }
    expect(steps).toBe(0)
    for (const d of [12, 22, 34]) {
      steps += Math.abs(gate.feed(d, t))
      t += 16
    }
    expect(steps).toBe(1)
  })

  it('the ramp-up of one swipe, with a wobble, is not a second swipe', () => {
    const gate = createWheelGate()
    let steps = 0
    let t = 0
    for (const d of [5, 12, 9, 20, 16, 30, 28, 40, 37, 30, 22, 14, 9, 6]) {
      steps += Math.abs(gate.feed(d, t))
      t += 16
    }
    expect(steps).toBe(1)
  })

  it('two mouse-wheel notches 120 ms apart step twice', () => {
    const gate = createWheelGate()
    expect(gate.feed(100, 0)).toBe(1)
    expect(gate.feed(100, 120)).toBe(1)
  })

  it('a burst of 40 equal events 10 ms apart steps once', () => {
    const gate = createWheelGate()
    let steps = 0
    for (let i = 0; i < 40; i++) steps += Math.abs(gate.feed(30, i * 10))
    expect(steps).toBe(1)
  })

  it('steps are never closer than 120 ms', () => {
    const gate = createWheelGate()
    expect(gate.feed(100, 0)).toBe(1)
    // A new gesture after an idle gap, but only 90 ms after the step: swallowed.
    expect(gate.feed(100, 90)).toBe(0)
    // ...and it is a gesture of its own, so it does not step later while it runs.
    expect(gate.feed(100, 130)).toBe(0)
  })

  it('noise under 4 px is ignored', () => {
    const gate = createWheelGate()
    expect(gate.feed(3, 0)).toBe(0)
    expect(gate.feed(-3.9, 10)).toBe(0)
    // Noise did not arm the gate: the first real event still steps.
    expect(gate.feed(10, 20)).toBe(1)
    // Noise does not keep a gesture alive: 200 ms later a real event is a new gesture.
    expect(gate.feed(2, 120)).toBe(0)
    expect(gate.feed(10, 220)).toBe(1)
  })

  it('deltaY sign gives direction: down is +1, up is -1', () => {
    expect(createWheelGate().feed(25, 0)).toBe(1)
    expect(createWheelGate().feed(-25, 0)).toBe(-1)
  })

  it('a change of direction inside a gesture does not step again', () => {
    const gate = createWheelGate()
    expect(gate.feed(30, 0)).toBe(1)
    expect(gate.feed(-30, 16)).toBe(0)
  })

  it('a custom idle gap is respected', () => {
    const gate = createWheelGate(300)
    expect(gate.feed(10, 0)).toBe(1)
    expect(gate.feed(10, 250)).toBe(0)
    expect(gate.feed(10, 250 + 300)).toBe(1)
  })
})
