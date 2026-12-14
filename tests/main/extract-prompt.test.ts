import { describe, expect, it } from 'vitest'
import extract from '../../src/main/engine/prompts/extract.md?raw'

describe('the extraction prompt: how many ideas a lesson gives (his note 2026-12-06)', () => {
  const howMany = extract.slice(extract.indexOf('## How many'), extract.indexOf('## Reusing'))

  it('counts by the lesson structure and topic, as an approximation, not a cap', () => {
    expect(howMany).toContain('main part of its plan')
    expect(howMany).toContain('approximation')
    expect(howMany).toContain('about 5')
    expect(howMany).not.toContain('Never more than')
  })

  it('counts what an earlier reading of the lesson already added', () => {
    expect(howMany).toContain('already added')
    expect(extract).toContain('This lesson already added')
  })

  it('uses no em dashes', () => {
    expect(extract).not.toContain('—')
  })
})
