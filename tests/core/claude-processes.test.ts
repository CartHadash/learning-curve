import { describe, expect, it } from 'vitest'
import {
  isSameProcess,
  leftoverNotice,
  leftovers,
  parseEntries,
  type Job,
  type Observed,
  type ProcessEntry
} from '../../src/core/processes/claude-processes'

const CLAUDE = '/Applications/Learning Curve.app/Contents/Resources/claude'
const START = 'Tue Dec  1 10:00:00 2026'

const entry = (pid: number, over: Partial<ProcessEntry> = {}): ProcessEntry => ({
  id: `p${pid}`,
  pid,
  pgid: pid,
  startedAt: START,
  command: CLAUDE,
  appPid: 100,
  job: { kind: 'paper-write', label: 'writing a paper' },
  ...over
})
const seen = (pid: number, over: Partial<Observed> = {}): Observed => ({
  pid,
  startedAt: START,
  command: `${CLAUDE} --output-format stream-json`,
  ...over
})

describe('isSameProcess', () => {
  it('needs the same start time and program', () => {
    expect(isSameProcess(entry(5), seen(5, { startedAt: 'Mon Nov 30 09:00:00 2026' }))).toBe(false)
    expect(isSameProcess(entry(5), seen(5, { command: '/usr/bin/vim notes.txt' }))).toBe(false)
    expect(isSameProcess(entry(5), seen(5))).toBe(true)
    expect(isSameProcess(entry(5, { startedAt: null }), seen(5))).toBe(false)
    expect(isSameProcess(entry(5), undefined)).toBe(false)
  })
})

describe('leftovers', () => {
  it('skips processes that are gone, reused or still owned by a live app', () => {
    const entries = [
      entry(1), // gone
      entry(2), // pid reused by something else
      entry(3, { appPid: 200 }), // its app is still running (the open app, or a dev copy)
      entry(4) // a true leftover
    ]
    const observed = new Map<number, Observed>([
      [2, seen(2, { startedAt: 'Wed Dec  2 08:00:00 2026', command: '/usr/bin/top' })],
      [3, seen(3)],
      [4, seen(4)]
    ])
    expect(leftovers(entries, observed, (pid) => pid === 200).map((e) => e.pid)).toEqual([4])
  })
})

describe('leftoverNotice', () => {
  const job = (label: string): Job => ({ kind: 'paper-write', label })

  it('joins jobs in plain English', () => {
    expect(leftoverNotice([])).toBeNull()
    expect(leftoverNotice([job('writing a paper')])).toBe(
      'Claude was still working from last time (writing a paper). It has been stopped.'
    )
    expect(
      leftoverNotice([job('writing a paper'), job('marking a paper'), job('the lesson “Planes”')])
    ).toBe(
      'Claude was still working from last time (writing a paper, marking a paper and the lesson “Planes”). It has been stopped.'
    )
  })
})

describe('parseEntries', () => {
  it('reads a missing or corrupt file as empty', () => {
    expect(parseEntries(null)).toEqual([])
    expect(parseEntries('{')).toEqual([])
    expect(parseEntries('[{"pid":"x"}]')).toEqual([])
    const list = [
      entry(4),
      entry(9, {
        startedAt: null,
        job: { kind: 'lesson', label: 'the lesson “Planes”', sessionId: 's1' }
      })
    ]
    expect(parseEntries(JSON.stringify(list))).toEqual(list)
  })
})
