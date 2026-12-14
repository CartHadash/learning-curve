import { describe, expect, it } from 'vitest'
import {
  DEFAULT_VIEW,
  LADDERS,
  layoutPhysics,
  parseViewSettings,
  snapTo,
  type SliderKey
} from '../../src/core/graph/view-settings'

describe('graph view settings', () => {
  it('every ladder has 11 monotonic steps with the default in the middle', () => {
    for (const k of Object.keys(LADDERS) as SliderKey[]) {
      const l = LADDERS[k]
      expect(l).toHaveLength(11)
      const up = l.every((v, i) => i === 0 || v > l[i - 1])
      const down = l.every((v, i) => i === 0 || v < l[i - 1])
      expect(up || down, k).toBe(true)
      expect(l[5], k).toBe(DEFAULT_VIEW[k])
    }
  })

  it('parseViewSettings(null) equals DEFAULT_VIEW', () => {
    expect(parseViewSettings(null)).toEqual(DEFAULT_VIEW)
  })

  it('falls back field by field', () => {
    const v = parseViewSettings(
      '{"labelSize":1.2,"spacing":"wide","areaNames":false,"groupBy":"colour","extra":1}'
    )
    expect(v.labelSize).toBe(1.2)
    expect(v.spacing).toBe(1)
    expect(v.areaNames).toBe(false)
    expect(v.groupBy).toBe('area')
    expect(v).not.toHaveProperty('extra')
  })

  it('the controls no longer in the panel always read as their defaults (2026-12-06)', () => {
    // An old tweak of a slider he can no longer see must not linger.
    const v = parseViewSettings('{"nodeSize":2,"friction":0.2,"repulsion":-640,"spacing":1.3}')
    expect(v.nodeSize).toBe(1)
    expect(v.friction).toBe(0.4)
    expect(v.repulsion).toBe(-220)
    expect(v.spacing).toBe(1.3)
  })

  it('Spacing scales the whole layout: link length by s, push apart by s squared', () => {
    expect(layoutPhysics(DEFAULT_VIEW)).toEqual({
      repulsion: -220,
      linkPull: 0.9,
      linkLength: 60,
      centrePull: 0.08,
      groupPull: 0.14,
      friction: 0.4
    })
    const wide = layoutPhysics({ ...DEFAULT_VIEW, spacing: 2 })
    expect(wide.linkLength).toBe(120)
    expect(wide.repulsion).toBe(-880)
    expect(wide.centrePull).toBe(0.08)
  })

  it('broken JSON gives the defaults', () => {
    expect(parseViewSettings('{')).toEqual(DEFAULT_VIEW)
  })

  it('snaps to the nearest step', () => {
    expect(snapTo('linkLength', 58)).toBe(60)
    expect(snapTo('nodeSize', NaN)).toBe(1)
  })
})
