import { describe, expect, it } from 'vitest'
import { createWheelGate } from '../../../src/core/home/wheel-gate'

describe('createWheelGate', () => {
  it('the first event of a gesture steps once', () => {
    const gate = createWheelGate()
    expect(gate.feed(40, 0)).toBe(1)
  })

  it('40 events 16 ms apart step once, however long the flick goes on', () => {
    const gate = createWheelGate()
    let steps = 0
    for (let i = 0; i < 40; i++) steps += Math.abs(gate.feed(30 - i * 0.5, i * 16))
    expect(steps).toBe(1)
  })

  it('a long momentum tail that fades out slowly is still one gesture while events keep coming', () => {
    const gate = createWheelGate()
    let steps = 0
    // 200 events, 120 ms apart: never a 150 ms gap, so never a second gesture.
    for (let i = 0; i < 200; i++) steps += Math.abs(gate.feed(6, i * 120))
    expect(steps).toBe(1)
  })

  it('a new gesture after 150 ms idle steps again', () => {
    const gate = createWheelGate()
    expect(gate.feed(40, 0)).toBe(1)
    expect(gate.feed(40, 100)).toBe(0)
    expect(gate.feed(40, 100 + 150)).toBe(1)
  })

  it('a pause just under the idle gap does not end the gesture', () => {
    const gate = createWheelGate()
    expect(gate.feed(40, 0)).toBe(1)
    expect(gate.feed(40, 149)).toBe(0)
  })

  it('deltaY sign gives direction: down is +1, up is -1', () => {
    expect(createWheelGate().feed(25, 0)).toBe(1)
    expect(createWheelGate().feed(-25, 0)).toBe(-1)
  })

  it('|deltaY| < 4 is ignored, and does not keep a gesture alive or start one', () => {
    const gate = createWheelGate()
    expect(gate.feed(3, 0)).toBe(0)
    expect(gate.feed(-3.9, 10)).toBe(0)
    // Noise did not arm the gate: the first real event still steps.
    expect(gate.feed(10, 20)).toBe(1)
    // Noise during the gesture does not stretch it past the idle gap.
    expect(gate.feed(2, 120)).toBe(0)
    expect(gate.feed(10, 200)).toBe(1)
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
