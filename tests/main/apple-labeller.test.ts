import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AppleLabeller, helperRun, type HelperRun } from '../../src/main/pipeline/apple-labeller'
import { PaidNotAllowed, type Labeller } from '../../src/main/pipeline/labeller'

const topics = [
  { code: 'T1', name: 'Made-up sequences' },
  { code: 'T2', name: 'Made-up lines' }
]
const items = [
  { id: 'a', snippet: 'Find the tenth term of a made-up sequence.' },
  { id: 'b', snippet: 'x'.repeat(900) }
]

/** The paid labeller, faked: it labels everything T2 and counts its calls. */
function fallback(): Labeller & { calls: number } {
  return {
    name: 'paid',
    calls: 0,
    async label(list) {
      this.calls++
      return { by: 'paid', labels: new Map(list.map((i) => [i.id, 'T2'])) }
    }
  }
}

/** A fake helper: answers by subcommand and keeps what it was sent. */
function fakeRun(replies: Record<string, string | Error>): HelperRun & { sent: string[] } {
  const sent: string[] = []
  const run = async (args: string[], input: string): Promise<string> => {
    sent.push(input)
    const r = replies[args[0]]
    if (r instanceof Error) throw r
    return r ?? ''
  }
  return Object.assign(run, { sent })
}

describe('AppleLabeller', () => {
  it('is free only when the helper says the model is on', async () => {
    const on = new AppleLabeller({
      run: fakeRun({ check: '{"available":true}' }),
      fallback: fallback()
    })
    const off = new AppleLabeller({
      run: fakeRun({ check: '{"available":false,"reason":"apple-intelligence-off"}' }),
      fallback: fallback()
    })
    const broken = new AppleLabeller({
      run: fakeRun({ check: new Error('no helper') }),
      fallback: fallback()
    })
    expect(await on.free()).toBe(true)
    expect(await off.free()).toBe(false)
    expect(await broken.free()).toBe(false)
  })

  it('sends topics and cut snippets as JSON and keeps only known ids and codes', async () => {
    const run = fakeRun({ label: '{"labels":{"a":"T1","b":"T9","z":"T1"},"failed":0}' })
    const paid = fallback()
    const got = await new AppleLabeller({ run, fallback: paid }).label(items, topics)
    expect(got).toEqual({ by: 'apple', labels: new Map([['a', 'T1']]) })
    expect(paid.calls).toBe(0)
    const sent = JSON.parse(run.sent[0]) as { topics: unknown[]; items: { snippet: string }[] }
    expect(sent.topics).toEqual(topics)
    expect(sent.items[1].snippet).toHaveLength(600)
  })

  it('falls back to the paid labeller on an error or when nothing was labelled', async () => {
    for (const reply of [new Error('lc-label exited with 2'), '{"labels":{},"failed":2}', 'oops']) {
      const paid = fallback()
      const got = await new AppleLabeller({ run: fakeRun({ label: reply }), fallback: paid }).label(
        items,
        topics
      )
      expect(got.by).toBe('paid')
      expect(got.labels.get('a')).toBe('T2')
      expect(paid.calls).toBe(1)
    }
  })

  it('asks first instead of falling back when the paid model is not allowed', async () => {
    const paid = fallback()
    const labeller = new AppleLabeller({
      run: fakeRun({ label: new Error('lc-label timed out') }),
      fallback: paid
    })
    await expect(labeller.label(items, topics, undefined, false)).rejects.toBeInstanceOf(
      PaidNotAllowed
    )
    expect(paid.calls).toBe(0)
  })
})

describe('helperRun', () => {
  const script = (body: string): string => {
    const dir = mkdtempSync(join(tmpdir(), 'lc-label-test-'))
    const file = join(dir, 'fake-helper.sh')
    writeFileSync(file, `#!/bin/sh\n${body}\n`)
    chmodSync(file, 0o755)
    return file
  }

  it('passes stdin through and gives back stdout', async () => {
    const run = helperRun(script('cat'))
    expect(await run(['label'], '{"made":"up"}', 5_000)).toBe('{"made":"up"}')
  })

  it('fails on a non-zero exit and on a timeout', async () => {
    await expect(helperRun(script('exit 2'))(['label'], '', 5_000)).rejects.toThrow(/exited with 2/)
    await expect(helperRun(script('sleep 5'))(['label'], '', 100)).rejects.toThrow(/timed out/)
  })
})
