import { describe, expect, it } from 'vitest'
import { isSchemeName, pairSchemes } from '../../../src/core/pipeline/pairing'

describe('isSchemeName', () => {
  it.each([
    'Algebra pack - Markscheme.pdf',
    'Algebra pack markscheme.pdf',
    'Sets_soluciones.1234.pdf',
    'soluciones_Sets.99.pdf',
    'Unit 3 (SOLUTIONS).pdf',
    '[Topic 2.1] LINES_solutions.pdf',
    'Paper 1 MS.pdf'
  ])('%s is a scheme', (name) => expect(isSchemeName(name)).toBe(true))

  it.each(['Solutions of quadratics.pdf', 'Algebra pack.pdf'])('%s is not', (name) =>
    expect(isSchemeName(name)).toBe(false)
  )
})

describe('pairSchemes', () => {
  it('pairs a pack with its markscheme', () => {
    expect(pairSchemes(['Algebra pack.pdf', 'Algebra pack - Markscheme.pdf'])).toEqual([
      { paper: 'Algebra pack.pdf', scheme: 'Algebra pack - Markscheme.pdf' }
    ])
  })

  it('ignores numeric id suffixes', () => {
    expect(pairSchemes(['Sets.1001.pdf', 'Sets_soluciones.1002.pdf'])).toEqual([
      { paper: 'Sets.1001.pdf', scheme: 'Sets_soluciones.1002.pdf' }
    ])
  })

  it('ignores a bracket year when it is the only difference', () => {
    expect(pairSchemes(['Unit 3 Vectors (2019).pdf', 'Unit 3 Vectors (SOLUTIONS).pdf'])).toEqual([
      { paper: 'Unit 3 Vectors (2019).pdf', scheme: 'Unit 3 Vectors (SOLUTIONS).pdf' }
    ])
  })

  it('pairs only when the match is unique', () => {
    expect(
      pairSchemes([
        'Unit 4 A (2019).pdf',
        'Unit 4 A (2020).pdf',
        'Unit 4 A (SOLUTIONS).pdf',
        'Algebra pack.pdf',
        'Algebra pack markscheme.pdf'
      ])
    ).toEqual([{ paper: 'Algebra pack.pdf', scheme: 'Algebra pack markscheme.pdf' }])
  })

  it('makes no pair when two schemes fit one paper', () => {
    expect(
      pairSchemes(['Geometry.pdf', 'Geometry - Markscheme.pdf', 'Geometry (SOLUTIONS).pdf'])
    ).toEqual([])
  })
})
