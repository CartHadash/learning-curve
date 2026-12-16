import { describe, expect, it } from 'vitest'
import {
  ACTIVITY_LIMITS,
  activityBlock,
  activityLine,
  mergeRuns,
  readActivity,
  readStored,
  withRun,
  type VisualActivity
} from '../../src/core/engine/visual-activity'

const ask = { q: 'More or less?', tries: [{ a: 'less', right: false }], shown: false }
const control = { name: 'n', label: 'Rectangles', tried: ['4', '8'], last: '8' }
const message = (activity: unknown, run = 'r1'): unknown => ({
  type: 'lc-visual-activity',
  run,
  activity
})

describe("reading a visual's message", () => {
  it('takes answers, settings, steps and replays', () => {
    const got = readActivity(
      message({ asks: [ask], controls: [control], steps: { reached: 3, of: 5 }, replays: 2 })
    )
    expect(got).toEqual({
      run: 'r1',
      activity: { asks: [ask], controls: [control], steps: { reached: 3, of: 5 }, replays: 2 }
    })
  })

  it('a visual only looked at says nothing', () => {
    expect(readActivity(message({ asks: [], controls: [], replays: 0 }))).toBeNull()
    expect(readActivity(message({ steps: { reached: 1, of: 4 } }))).toBeNull()
    expect(readActivity(message({ controls: [{ ...control, tried: [] }] }))).toBeNull()
  })

  it('refuses other messages, odd run names and shapes', () => {
    expect(readActivity({ type: 'lc-visual-height', height: 4 })).toBeNull()
    expect(readActivity(message({ replays: 1 }, '<script>'))).toBeNull()
    expect(readActivity(message({ replays: 1 }, 'x'.repeat(41)))).toBeNull()
    expect(readActivity(message('replays'))).toBeNull()
    expect(readActivity(null)).toBeNull()
    expect(readActivity(message({ replays: -3, asks: 'all' }))).toBeNull()
  })

  it('cuts everything to size, and keeps text on one line', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ ...ask, q: `Q${i}` }))
    const long = {
      q: 'Line one\nline two\u0000' + 'x'.repeat(500),
      tries: Array.from({ length: 20 }, () => ({ a: 'y'.repeat(300), right: 'yes' })),
      shown: true
    }
    const a = readActivity(
      message({
        asks: [long, ...many],
        controls: Array.from({ length: 20 }, (_, i) => ({
          name: 'c' + i,
          last: '1',
          tried: Array.from({ length: 40 }, (_, j) => String(j))
        })),
        steps: { reached: 999, of: 999 },
        replays: 1e6
      })
    )!.activity
    expect(a.asks).toHaveLength(ACTIVITY_LIMITS.asks)
    expect(a.asks[0].q.includes('\n') || a.asks[0].q.includes('\u0000')).toBe(false)
    expect(a.asks[0].q.length).toBeLessThanOrEqual(ACTIVITY_LIMITS.question)
    expect(a.asks[0].tries).toHaveLength(ACTIVITY_LIMITS.tries)
    expect(a.asks[0].tries[0].right).toBe(false) // only `true` counts as marked right
    expect(a.asks[0].tries[0].a.length).toBeLessThanOrEqual(ACTIVITY_LIMITS.answer)
    expect(a.controls).toHaveLength(ACTIVITY_LIMITS.controls)
    expect(a.controls[0].tried).toHaveLength(ACTIVITY_LIMITS.tried)
    expect(a.controls[0].label).toBe('c0') // no label: its name
    expect(a.steps).toEqual({ reached: 40, of: 40 })
    expect(a.replays).toBe(ACTIVITY_LIMITS.replays)
  })
})

describe('kept with the visual', () => {
  const one: VisualActivity = { asks: [ask], controls: [control], replays: 0 }

  it('keeps the newest few runs, a run replacing its own earlier summary', () => {
    let s = readStored(null)
    for (let i = 0; i < 6; i++) s = withRun(s, 'r' + i, one, i)
    s = withRun(s, 'r5', { ...one, replays: 1 }, 9)
    expect(s.runs.map((r) => r.run)).toEqual(['r2', 'r3', 'r4', 'r5'])
    expect(readStored(JSON.stringify(s))).toEqual(s)
  })

  it('an unreadable store starts again empty', () => {
    expect(readStored('{oops')).toEqual({ runs: [], told: null })
    expect(readStored(JSON.stringify({ runs: [{ run: 'r', at: 1, activity: 'x' }] })).runs).toEqual(
      []
    )
  })

  it('merges runs: answers by question, settings by name, replays added', () => {
    const merged = mergeRuns([
      { run: 'a', at: 1, activity: { ...one, replays: 1 } },
      {
        run: 'b',
        at: 2,
        activity: {
          asks: [{ ...ask, tries: [{ a: 'more', right: true }] }],
          controls: [{ ...control, tried: ['8', '20'], last: '20' }],
          steps: { reached: 2, of: 3 },
          replays: 1
        }
      }
    ])!
    expect(merged.asks[0].tries.map((t) => t.a)).toEqual(['less', 'more'])
    expect(merged.controls[0]).toMatchObject({ tried: ['4', '8', '20'], last: '20' })
    expect(merged.replays).toBe(2)
    expect(merged.steps).toEqual({ reached: 2, of: 3 })
  })
})

describe('the words the tutor gets', () => {
  it('plain facts, with the marking named as the visual’s own', () => {
    const line = activityLine('Riemann sum', {
      asks: [
        {
          q: 'More or less?',
          tries: [
            { a: 'less', right: false },
            { a: 'more', right: true }
          ],
          shown: false
        },
        { q: 'How many?', tries: [], shown: true }
      ],
      controls: [control, { name: 'on', label: 'on', tried: ['on'], last: 'on' }],
      steps: { reached: 3, of: 4 },
      replays: 2
    })
    expect(line).toBe(
      '- "Riemann sum": answered "More or less?" with "less" (the visual marked it wrong), then "more" (the visual marked it right); asked it to show the answer to "How many?"; Rectangles (n): stopped at 2 settings (4, 8), left at 8; on: set to on; went to step 3 of 4; played it again twice.'
    )
    expect(activityLine('x', null)).toBeNull()
  })

  it('the block says it is exploration, low weight and no evidence either way', () => {
    expect(activityBlock([])).toBeNull()
    const block = activityBlock(['- a', '- b', '- c', '- d', '- e'])!
    expect(block).toMatch(/exploration only, low weight/)
    expect(block).toMatch(/not evidence that he understands or misunderstands/)
    expect(block.split('\n')).toHaveLength(1 + ACTIVITY_LIMITS.visuals)
  })
})
