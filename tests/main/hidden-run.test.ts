import { EventEmitter } from 'node:events'
import { describe, expect, it, vi, type Mock } from 'vitest'
import {
  exitFor,
  keepUntilClosed,
  NOTIFY_SETTLE_MS,
  REFRESH_TIMEOUT_MS,
  runHiddenBrief,
  SEND_WORST_MS,
  TELEGRAM_TIMEOUT_MS,
  TELEGRAM_RETRY_MS,
  TELEGRAM_TRIES
} from '../../src/main/brief/hidden-run'
import type { BriefChannel } from '../../src/main/brief/brief-service'

type Sent = { sent: BriefChannel[]; skipped: string | null }
type FakeBrief = {
  due: Mock<() => boolean>
  owed: Mock<() => BriefChannel[]>
  send: Mock<() => Promise<Sent>>
}
type Deps = {
  brief: FakeBrief
  wait: Mock<(ms: number) => Promise<void>>
  sent: Set<BriefChannel>
  log: Mock<(msg: string) => void>
}

/** A brief whose answers are scripted: `owed` drops what each send reports as sent. */
function fakeBrief(opts: {
  due?: boolean
  owed?: BriefChannel[]
  sends: Array<BriefChannel[] | Error>
}): FakeBrief {
  let owed = [...(opts.owed ?? ['mac', 'telegram'])]
  const sends = [...opts.sends]
  return {
    due: vi.fn(() => opts.due ?? true),
    owed: vi.fn(() => owed),
    send: vi.fn(async (): Promise<Sent> => {
      const next = sends.shift() ?? []
      if (next instanceof Error) throw next
      owed = owed.filter((c) => !next.includes(c))
      return { sent: next, skipped: next.length ? null : 'nothing sent' }
    })
  }
}

const deps = (brief: FakeBrief): Deps => ({
  brief,
  wait: vi.fn<(ms: number) => Promise<void>>(() => Promise.resolve()),
  sent: new Set<BriefChannel>(),
  log: vi.fn<(msg: string) => void>()
})

describe('runHiddenBrief', () => {
  it('pins the timings', () => {
    expect(NOTIFY_SETTLE_MS).toBe(3000)
    expect(TELEGRAM_TRIES).toBe(4)
    expect(TELEGRAM_RETRY_MS).toBe(20_000)
    expect(SEND_WORST_MS).toBe(REFRESH_TIMEOUT_MS + TELEGRAM_TIMEOUT_MS)
  })

  it('quits without sending when the brief is not due', async () => {
    const d = deps(fakeBrief({ due: false, sends: [] }))
    expect(await runHiddenBrief(d)).toBe('quit')
    expect(d.brief.send).not.toHaveBeenCalled()
    expect(d.wait).not.toHaveBeenCalled()
  })

  it('keeps the notification after one send that reached both channels', async () => {
    const d = deps(fakeBrief({ sends: [['mac', 'telegram']] }))
    expect(await runHiddenBrief(d)).toBe('keep-notifications')
    expect(d.brief.send).toHaveBeenCalledTimes(1)
    expect(d.wait.mock.calls).toEqual([[3000]])
    expect([...d.sent].sort()).toEqual(['mac', 'telegram'])
  })

  it('mac sent, telegram failing: keeps the notification', async () => {
    const d = deps(fakeBrief({ sends: [['mac'], [], [], []] }))
    expect(await runHiddenBrief(d)).toBe('keep-notifications')
    expect(d.brief.send).toHaveBeenCalledTimes(4)
    expect(d.wait.mock.calls).toEqual([[20_000], [20_000], [20_000], [3000]])
    expect(exitFor(d.sent)).toBe('keep-notifications')
  })

  it('quits when only Telegram was sent, without the settle wait', async () => {
    const d = deps(fakeBrief({ owed: ['telegram'], sends: [['telegram']] }))
    expect(await runHiddenBrief(d)).toBe('quit')
    expect(d.wait).not.toHaveBeenCalledWith(3000)
  })

  it('logs a throw on the first try and quits', async () => {
    const d = deps(fakeBrief({ sends: [new Error('no data')] }))
    expect(await runHiddenBrief(d)).toBe('quit')
    expect(d.log).toHaveBeenCalledTimes(1)
    expect(d.brief.send).toHaveBeenCalledTimes(1)
  })

  it('keeps the notification when a later try throws after the Mac one was sent', async () => {
    const d = deps(fakeBrief({ sends: [['mac'], new Error('network')] }))
    expect(await runHiddenBrief(d)).toBe('keep-notifications')
    expect(d.brief.send).toHaveBeenCalledTimes(2)
    expect(d.log).toHaveBeenCalledTimes(1)
  })
})

describe('runHiddenBrief deadline', () => {
  it('starts no retry that could end past the deadline, and still keeps the notification', async () => {
    // Each send takes its worst case; the clock moves with every wait and send.
    let t = 0
    const brief = fakeBrief({ sends: [['mac'], [], [], []] })
    const send = brief.send.getMockImplementation()!
    brief.send.mockImplementation(async () => {
      const r = await send()
      t += SEND_WORST_MS
      return r
    })
    const d = deps(brief)
    d.wait.mockImplementation(async (ms) => {
      t += ms
    })
    const how = await runHiddenBrief({ ...d, now: () => t, deadline: 3 * 60_000 })
    // Tries start at 0, 55 s and 110 s; a fourth at 145 s could run to 203 s, so it never starts.
    expect(brief.send).toHaveBeenCalledTimes(3)
    expect(d.wait.mock.calls).toEqual([[20_000], [20_000], [3000]])
    expect(t).toBeLessThanOrEqual(3 * 60_000)
    expect(how).toBe('keep-notifications')
  })

  it('sends nothing when even the first try could outrun the deadline', async () => {
    const d = deps(fakeBrief({ sends: [['mac', 'telegram']] }))
    const how = await runHiddenBrief({ ...d, now: () => 0, deadline: SEND_WORST_MS })
    expect(d.brief.send).not.toHaveBeenCalled()
    expect(how).toBe('quit')
  })
})

describe('exitFor', () => {
  it('keeps notifications only when the Mac one was sent', () => {
    expect(exitFor(new Set())).toBe('quit')
    expect(exitFor(new Set<BriefChannel>(['telegram']))).toBe('quit')
    expect(exitFor(new Set<BriefChannel>(['mac']))).toBe('keep-notifications')
  })
})

describe('keepUntilClosed', () => {
  it('holds a notification until it closes', () => {
    const live = new Set<EventEmitter>()
    const n = new EventEmitter()
    expect(keepUntilClosed(n, live)).toBe(n)
    expect(live.has(n)).toBe(true)
    n.emit('close')
    expect(live.has(n)).toBe(false)
  })

  it('lets go of a notification once it is clicked, in case close never comes', () => {
    const live = new Set<EventEmitter>()
    const n = keepUntilClosed(new EventEmitter(), live)
    n.emit('click')
    expect(live.has(n)).toBe(false)
  })
})
