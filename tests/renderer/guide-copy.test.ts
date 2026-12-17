import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import en from '../../src/shared/locales/en/guide.json'
import ru from '../../src/shared/locales/ru/guide.json'

/** Every string under a node, flattened. */
const strings = (node: unknown): string[] =>
  typeof node === 'string' ? [node] : Object.values(node as object).flatMap(strings)

describe('Guide copy is short (he scrolled too much, 2026-12-06)', () => {
  it('each How it works part is a few lines', () => {
    for (const part of Object.values(en.how)) expect(part.body.length).toBeLessThanOrEqual(260)
    for (const part of Object.values(ru.how)) expect(part.body.length).toBeLessThanOrEqual(320)
  })

  it('the privacy page is about a third shorter than at first (4357 / 4559 characters)', () => {
    const total = (p: object): number => strings(p).join('').length
    // +60 on 2026-12-17 for the daily update check, which the page must name: still a third shorter.
    expect(total(en.privacy)).toBeLessThanOrEqual(2960)
    expect(total(ru.privacy)).toBeLessThanOrEqual(3160)
  })

  it('the page is wide enough to read without much scrolling', () => {
    const css = readFileSync('src/renderer/src/guide/guide.css', 'utf8')
    expect(css).toContain('max-width: calc(72ch + 48px);')
  })
})
