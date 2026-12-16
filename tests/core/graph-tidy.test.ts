import { describe, expect, it } from 'vitest'
import { makeI18n } from '../../src/shared/i18n'
import { parseTidy } from '../../src/core/graph/tidy'

const block = (o: unknown): string => `\`\`\`json\n${JSON.stringify(o)}\n\`\`\``

describe('parseTidy', () => {
  it('reads concepts with the ideas each replaces', () => {
    const r = parseTidy(
      block({
        concepts: [
          {
            text: 'Basic slices are views; fancy indexing makes copies',
            example: 'x[2:6] is a view, x[[2,3]] a copy',
            area: 'Programming',
            tag: 'NumPy',
            from: [1, 2, 5]
          }
        ]
      }),
      new Set([1, 2, 3, 5])
    )
    expect(r).toEqual({
      ok: true,
      value: [
        {
          text: 'Basic slices are views; fancy indexing makes copies',
          example: 'x[2:6] is a view, x[[2,3]] a copy',
          area: 'Programming',
          tag: 'numpy',
          from: [1, 2, 5]
        }
      ]
    })
  })

  it('rejects the whole reply when it names an idea that does not exist', () => {
    const r = parseTidy(
      block({ concepts: [{ text: 'A concept here', from: [1, 9] }] }),
      new Set([1])
    )
    expect(r.ok).toBe(false)
  })

  it('rejects the whole reply when one idea goes into two concepts', () => {
    const r = parseTidy(
      block({
        concepts: [
          { text: 'First concept here', from: [1, 2] },
          { text: 'Second concept here', from: [2, 3] }
        ]
      }),
      new Set([1, 2, 3])
    )
    expect(r.ok).toBe(false)
  })

  it('rejects a reply with no concepts or no json', () => {
    expect(parseTidy(block({ concepts: [] }), new Set([1])).ok).toBe(false)
    expect(parseTidy('Sorry, I cannot.', new Set([1])).ok).toBe(false)
  })
})

describe('parseTidy in Russian', () => {
  const ru = makeI18n('ru').t

  it('says what was wrong with the tidy-up in Russian', () => {
    const known = new Set([1, 2])
    const concept = (from: number[], text = 'Срезы — это представления массива'): unknown => ({
      text,
      from
    })
    expect(parseTidy('no json here', known, ru)).toEqual({
      ok: false,
      error: 'В ответе при наведении порядка нет читаемого JSON.'
    })
    expect(parseTidy(block({ nope: 1 }), known, ru)).toEqual({
      ok: false,
      error: 'Ответ при наведении порядка пришёл не в том виде.'
    })
    expect(parseTidy(block({ concepts: [] }), known, ru)).toEqual({
      ok: false,
      error: 'Наведение порядка ничего не вернуло.'
    })
    expect(parseTidy(block({ concepts: [concept([1], 'x')] }), known, ru)).toEqual({
      ok: false,
      error: 'Одно из понятий при наведении порядка слишком короткое или слишком длинное.'
    })
    expect(parseTidy(block({ concepts: [concept([9])] }), known, ru)).toEqual({
      ok: false,
      error: 'При наведении порядка названа идея, которой нет в Вашем графе знаний.'
    })
    expect(parseTidy(block({ concepts: [concept([1]), concept([1])] }), known, ru)).toEqual({
      ok: false,
      error: 'При наведении порядка одна идея попала в два понятия.'
    })
  })
})
