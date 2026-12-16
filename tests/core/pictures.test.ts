import { describe, expect, it } from 'vitest'
import {
  betterText,
  isPictureHeavy,
  letters,
  looksPictured,
  needsVision,
  pictureScore,
  titleOnly,
  visionText
} from '../../src/core/library/pictures'

// Made-up slide text only: never real slides in tests.
const TITLE_20 = '2) Fictitious Integrals' // exactly 20 letters and digits
const PROSE =
  'A made-up paragraph of plain prose about rivers and the sea. It runs over several lines\n' +
  'and says nothing about formulas, only words in full sentences, as a page of notes would.\n' +
  'The third line carries on in the same calm way so the page is clearly text, not a picture.'

describe('picture slides rules', () => {
  it('counts letters and digits only', () => {
    expect(letters(TITLE_20)).toBe(20)
    expect(letters('  = + ( ) ')).toBe(0)
  })

  it('a titled picture slide of exactly 20 letters counts as a picture', () => {
    expect(titleOnly(TITLE_20)).toBe(true)
    expect(looksPictured(TITLE_20)).toBe(true)
  })

  it('a sentence or a page of prose is text, not a picture', () => {
    expect(looksPictured('The three-way handshake opens a TCP connection.')).toBe(false)
    expect(looksPictured(PROSE)).toBe(false)
    expect(looksPictured('')).toBe(true)
  })

  it('a deck of title-only slides is picture-heavy; a text file is not', () => {
    expect(isPictureHeavy([TITLE_20, 'Made-up examples', '', PROSE])).toBe(true)
    expect(isPictureHeavy([PROSE, PROSE, PROSE, TITLE_20])).toBe(false)
    expect(isPictureHeavy([])).toBe(false)
  })

  it('keeps the recognised text only when the picture held clearly more', () => {
    const recognised = `${TITLE_20}\n(F(x)de = f(x) +C\nwhere F is a made-up function`
    expect(betterText(TITLE_20, recognised)).toBe(recognised)
    // Recognition of a text page reads the same words, perhaps with slips: the embedded text stays.
    expect(betterText(PROSE, PROSE.replace('rivers', 'rlvers'))).toBe(PROSE)
    expect(betterText('', 'only in the picture')).toBe('only in the picture')
  })

  it('sends maths and graphs to the vision model, never plain prose', () => {
    const formula = `${TITLE_20}\n(F(x)de = f(x) +C`
    expect(pictureScore(formula)).toBeGreaterThanOrEqual(2)
    expect(needsVision(TITLE_20, formula)).toBe(true)
    const graph = 'Made-up area\ny\n0\n1\n2\nx\nshaded region'
    expect(needsVision('', graph)).toBe(true)
    expect(needsVision('', 'A photo of a made-up beach at sunset with a dog')).toBe(false)
    // All the maths is in the embedded text already: no need to look.
    expect(needsVision(`${PROSE}\nf(x) = x^2`, `${PROSE}\nf(x) = x^2`)).toBe(false)
  })

  it('reads the model reply as page text', () => {
    expect(visionText('```markdown\n# Title\n$x^2$\n```')).toBe('# Title\n$x^2$')
    expect(visionText('   ')).toBeNull()
    expect(visionText('a'.repeat(9000))).toHaveLength(6000)
  })
})
