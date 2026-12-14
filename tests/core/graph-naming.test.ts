import { describe, expect, it } from 'vitest'
import { makeI18n } from '../../src/shared/i18n'
import { editedName, parseNames } from '../../src/core/graph/naming'

const block = (o: unknown): string => `Here.\n\n\`\`\`json\n${JSON.stringify(o)}\n\`\`\``

describe('parseNames', () => {
  it('reads names for ideas and next ideas, and short notes', () => {
    const r = parseNames(
      block({
        ideas: [{ id: 1, name: 'Broadcasting' }],
        next: [{ id: 2, name: 'Strides' }],
        notes: [{ id: 4, note: 'so shapes line up' }]
      }),
      new Set([1]),
      new Set([2]),
      new Set([4])
    )
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect([...r.value.ideas]).toEqual([[1, 'Broadcasting']])
    expect([...r.value.next]).toEqual([[2, 'Strides']])
    expect([...r.value.notes]).toEqual([[4, 'so shapes line up']])
  })

  it('ignores unknown ids, names that are too long and notes that are too long', () => {
    const r = parseNames(
      block({
        ideas: [
          { id: 1, name: 'Views vs copies' },
          { id: 9, name: 'Not asked for' },
          { id: 3, name: 'a name of far too many words here' },
          { id: 5, name: 42 }
        ],
        notes: [{ id: 4, note: 'one two three four five six seven eight nine ten' }]
      }),
      new Set([1, 3, 5]),
      new Set(),
      new Set([4])
    )
    expect(r.ok && [...r.value.ideas]).toEqual([[1, 'Views vs copies']])
    expect(r.ok && r.value.notes.size).toBe(0)
  })

  it('refuses a reply with no json', () => {
    const r = parseNames('Sorry, I cannot.', new Set([1]), new Set(), new Set())
    expect(r.ok).toBe(false)
  })
})

describe('editedName', () => {
  it('keeps a short name, clears an empty one and refuses a long one', () => {
    expect(editedName(' Broadcasting ')).toBe('Broadcasting')
    expect(editedName('   ')).toBeNull()
    expect(() => editedName('one two three four five six')).toThrow(
      'Keep a name to 4 words and 32 characters.'
    )
  })
})

describe('editedName in Russian', () => {
  it('asks for a shorter name in Russian', () => {
    expect(() => editedName('one two three four five six', makeI18n('ru').t)).toThrow(
      'Название должно быть не длиннее 4 слов и 32 символов.'
    )
  })
})
