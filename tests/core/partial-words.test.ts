import { describe, expect, it, vi } from 'vitest'
import { joinWords, partialField, WordsWatcher } from '../../src/core/engine/partial-words'

describe('partialField', () => {
  it('reads a field cut off anywhere, as much as has arrived', () => {
    const json = '{"words":"Right: the slope is 4.\\nNow try","kind":"math"}'
    expect(partialField(json.slice(0, 5), 'words')).toBeNull()
    expect(partialField(json.slice(0, 10), 'words')).toBe('')
    expect(partialField(json.slice(0, 20), 'words')).toBe('Right: the')
    expect(partialField(json.slice(0, 40), 'words')).toBe('Right: the slope is 4.\nNow tr')
    expect(partialField(json, 'words')).toBe('Right: the slope is 4.\nNow try')
  })

  it('leaves out an escape cut in half until the rest comes', () => {
    expect(partialField('{"words":"a \\', 'words')).toBe('a ')
    expect(partialField('{"words":"a \\u00', 'words')).toBe('a ')
    expect(partialField('{"words":"a \\u00e9', 'words')).toBe('a é')
    expect(partialField('{"words":"$h \\\\to 0$ and \\"so\\"', 'words')).toBe('$h \\to 0$ and "so"')
  })

  it('finds the field after others, and never inside a nested object or a value', () => {
    const json =
      '{"kind":"code","code":{"words":"no","tests":[{"name":"words"}]},"prompt":"words","words":"Yes'
    expect(partialField(json, 'words')).toBe('Yes')
    expect(partialField('{"prompt":"x","options":["words","b"]', 'words')).toBeNull()
  })

  it('gives nothing for a field that is no string', () => {
    expect(partialField('{"words":5,"kind":"math"}', 'words')).toBeNull()
  })
})

describe('WordsWatcher', () => {
  it('passes on the words of a check or question whenever they grow, and nothing else', () => {
    const onWords = vi.fn()
    const w = new WordsWatcher(onWords)
    w.update(0, 'set_current_node', '{"id":"n1"}')
    w.update(1, 'ask_check', '{"words":"')
    w.update(1, 'ask_check', '{"words":"  Hel')
    w.update(1, 'ask_check', '{"words":"  Hello","kind"')
    w.update(1, 'ask_check', '{"words":"  Hello","kind":"math"}')
    expect(onWords.mock.calls).toEqual([['Hel'], ['Hello']])
    w.reset()
    w.update(0, 'ask_question', '{"words":"Hello"')
    expect(onWords).toHaveBeenLastCalledWith('Hello')
  })

  it('does nothing without a listener', () => {
    expect(() => new WordsWatcher().update(0, 'ask_check', '{"words":"x"')).not.toThrow()
  })
})

describe('joinWords', () => {
  it('puts the words after the text when they say something new', () => {
    expect(joinWords('Nice work.', 'What year are you in?')).toBe(
      'Nice work.\n\nWhat year are you in?'
    )
  })

  it('gives the words alone when nothing was written before them', () => {
    expect(joinWords('  ', 'What year are you in?')).toBe('What year are you in?')
  })

  it('never repeats a question already written as text (ChatGPT writes it before the call)', () => {
    const q = 'What year or stage of the IB are you in?'
    expect(joinWords(q, q)).toBe(q)
    expect(joinWords(`${q}\n`, `${q.toLowerCase()}  `)).toBe(q)
    expect(joinWords(`Got it.\n\n${q}`, `Thanks!\n\n${q}`)).toBe(`Got it.\n\n${q}\n\nThanks!`)
  })

  it('hides words still streaming in while they match the start of what was written', () => {
    const q = 'What levels are German B, Business, and Physics?'
    expect(joinWords(q, 'What levels are')).toBe(q)
    expect(joinWords(q, 'What levels are you')).toBe(`${q}\n\nWhat levels are you`)
  })
})
