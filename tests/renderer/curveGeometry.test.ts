import { describe, expect, it } from 'vitest'
import { planShape } from '../../src/core/lesson/plan-shape'
import {
  climb,
  layoutCurve,
  layoutTree,
  type CurveFrame
} from '../../src/renderer/src/lesson/curveGeometry'
import { treeFrame } from '../../src/renderer/src/lesson/treeFrame'

const frame: CurveFrame = {
  width: 400,
  height: 60,
  padX: 20,
  padTop: 6,
  padBottom: 6,
  laneGap: 10,
  minRise: 16,
  lead: 14
}
const step = (id: string, dependsOn: string[] = []): { id: string; dependsOn: string[] } => ({
  id,
  dependsOn
})

describe('the lesson curve', () => {
  it('climbs from a flat foot to a level top', () => {
    expect(climb(0)).toBe(0)
    expect(climb(1)).toBeCloseTo(1)
    expect(climb(0.5)).toBeGreaterThan(climb(0.25))
    // Slow at both ends, fast in the middle.
    expect(climb(0.1)).toBeLessThan(0.1)
    expect(climb(0.9)).toBeGreaterThan(0.9)
  })

  it('a straight plan runs left to right and upward, inside the frame', () => {
    const { points, strands, start } = layoutCurve(
      planShape([step('a'), step('b'), step('c'), step('d')]),
      frame
    )
    const at = ['a', 'b', 'c', 'd'].map((id) => points.get(id)!)
    for (let i = 1; i < at.length; i++) {
      expect(at[i].x).toBeGreaterThan(at[i - 1].x)
      expect(at[i].y).toBeLessThan(at[i - 1].y)
    }
    expect(at[0]).toEqual({ x: 20, y: 54 })
    expect(at[3]).toEqual({ x: 380, y: 6 })
    // One stroke into the first step, then one between each pair.
    expect(strands.map((s) => `${s.from ?? ''}>${s.to}`)).toEqual(['>a', 'a>b', 'b>c', 'c>d'])
    expect(start.x).toBeLessThan(at[0].x)
    // The dot can ride a stroke: its points run from one step to the next.
    const ride = strands[1].along
    expect(ride[0]).toEqual(at[0])
    expect(ride.at(-1)!.x).toBeCloseTo(at[1].x)
    expect(ride.at(-1)!.y).toBeCloseTo(at[1].y)
  })

  it('strands stand apart, closer together when the frame is short', () => {
    const shape = planShape([step('a'), step('b'), step('c', ['a', 'b'])])
    const roomy = layoutCurve(shape, frame).points
    expect(roomy.get('b')!.y - roomy.get('a')!.y).toBe(10)
    const tight = layoutCurve(shape, { ...frame, height: 32 }).points
    expect(tight.get('b')!.y - tight.get('a')!.y).toBe(4)
  })

  it('a stroke that crosses a column goes through its own place there', () => {
    const shape = planShape([step('a'), step('b', ['a']), step('d', ['a', 'b'])])
    const { strands, points } = layoutCurve(shape, frame)
    const long = strands.find((s) => s.from === 'a' && s.to === 'd')!
    // Two curves joined: more points than a stroke between neighbours, and it misses step b.
    expect(long.along.length).toBeGreaterThan(strands.find((s) => s.to === 'b')!.along.length)
    const b = points.get('b')!
    const nearest = Math.min(...long.along.map((p) => Math.hypot(p.x - b.x, p.y - b.y)))
    expect(nearest).toBeGreaterThan(5)
  })

  it('as a tree it stands upright: the first step at the foot, and steps side by side are not level', () => {
    // a, then b and c beside each other, then d.
    const shape = planShape([step('a'), step('b', ['a']), step('c', ['a']), step('d', ['b', 'c'])])
    const frame = treeFrame('rail', shape, 400)
    const { points, strands, start } = layoutTree(shape, frame)
    const at = (id: string): { x: number; y: number } => points.get(id)!
    // Up the window: each row is higher than the one before, inside the frame.
    expect(at('a').y).toBeGreaterThan(at('b').y)
    expect(at('b').y).toBeGreaterThan(at('d').y)
    expect(at('c').y).toBeGreaterThan(at('d').y)
    for (const id of ['a', 'b', 'c', 'd']) {
      expect(at(id).x).toBeGreaterThan(0)
      expect(at(id).x).toBeLessThan(frame.width)
      expect(at(id).y).toBeGreaterThan(0)
      expect(at(id).y).toBeLessThan(frame.height)
    }
    // b and c stand apart, and one a little above the other, so neither hides behind a stroke.
    expect(Math.abs(at('b').x - at('c').x)).toBeGreaterThanOrEqual(frame.laneGap - 1)
    expect(Math.abs(at('b').y - at('c').y)).toBeGreaterThan(2)
    // The root is under the first step.
    expect(start.y).toBeGreaterThan(at('a').y)
    expect(strands.map((s) => `${s.from ?? ''}>${s.to}`).sort()).toEqual(
      ['>a', 'a>b', 'a>c', 'b>d', 'c>d'].sort()
    )
  })

  it('a longer plan gets a taller tree, up to the room it is given', () => {
    const line = (n: number): ReturnType<typeof planShape> =>
      planShape(Array.from({ length: n }, (_, i) => step(`s${i}`, i ? [`s${i - 1}`] : [])))
    expect(treeFrame('rail', line(8), 1000).height).toBeGreaterThan(
      treeFrame('rail', line(3), 1000).height
    )
    expect(treeFrame('rail', line(30), 300).height).toBeLessThanOrEqual(
      treeFrame('rail', line(30), 1000).height
    )
  })
})
