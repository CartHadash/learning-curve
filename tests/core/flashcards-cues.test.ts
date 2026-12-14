import { describe, expect, it } from 'vitest'
import { cleanCue, parseCues, keyWords, CUE_MAX } from '../../src/core/flashcards/cues'

const slices = { name: 'Views vs copies', text: 'Basic slices share memory with the array' }

describe('cleanCue', () => {
  it('keeps a question that asks for the idea', () => {
    const cue = 'What happens to the original array when you change a basic slice of it?'
    expect(cleanCue(cue, slices)).toBe(cue)
  })

  it('drops a cue that repeats the statement', () => {
    expect(cleanCue('Do basic slices share memory with the array?', slices)).toBeNull()
  })

  it("the idea's name may appear", () => {
    const idea = {
      name: 'Broadcasting',
      text: 'Broadcasting aligns array shapes from the trailing dimension'
    }
    const cue = 'How does broadcasting decide which dimensions of two arrays line up?'
    expect(cleanCue(cue, idea)).toBe(cue)
  })

  it('needs a question mark', () => {
    expect(cleanCue('Explain what a basic slice is.', slices)).toBeNull()
  })

  it('too short or too long', () => {
    expect(cleanCue('Why x?', slices)).toBeNull()
    expect(cleanCue(`Why ${'x'.repeat(CUE_MAX - 4)}?`, slices)).toBeNull() // 141
    const ok = `Why ${'x'.repeat(CUE_MAX - 5)}?` // 140
    expect(ok).toHaveLength(CUE_MAX)
    expect(cleanCue(ok, slices)).toBe(ok)
  })

  it('one line, quotes stripped', () => {
    const idea = { name: null, text: 'Срез массива делит память с исходным массивом' }
    expect(cleanCue('  «Что происходит с массивом,\n если изменить его срез?»  ', idea)).toBe(
      'Что происходит с массивом, если изменить его срез?'
    )
    expect(cleanCue('"What changes in a view when you edit it?"', slices)).toBe(
      'What changes in a view when you edit it?'
    )
  })

  it('keeps LaTeX', () => {
    const idea = { name: null, text: 'The power rule: the derivative of x^n is n x^(n-1)' }
    const cue = 'What is $\\frac{d}{dx}x^n$ in terms of $n$?'
    expect(cleanCue(cue, idea)).toBe(cue)
  })
})

describe('cleanCue, fix round 1', () => {
  const ru = { name: null, text: 'Срез массива делит память с исходным массивом' }
  it('sees through Russian endings', () => {
    expect(cleanCue('Почему срезы массивов делят память с исходными массивами?', ru)).toBeNull()
  })
  it('sees formulas and code tokens', () => {
    const idea = { name: null, text: 'The derivative of x^n is n x^(n-1)' }
    expect(cleanCue('Is the derivative of x^n equal to n x^(n-1)?', idea)).toBeNull()
    const ok = 'What is the derivative of a power of x?'
    expect(cleanCue(ok, idea)).toBe(ok)
  })
  it('lets a cue name an idea that is only its name', () => {
    const a = 'Which rule gives the derivative of a power of x, Power rule?'
    expect(cleanCue(a, { name: 'Power rule', text: 'Power rule' })).toBe(a)
    const b = 'Which theorem says a smooth curve has a point whose slope equals its average slope?'
    expect(cleanCue(b, { name: null, text: 'Mean value theorem' })).toBe(b)
  })
  it('strips more wrapping quotes', () => {
    expect(cleanCue('\u2018What changes in a view when you edit it?\u2019', slices)).toBe(
      'What changes in a view when you edit it?'
    )
    expect(cleanCue('\u201eWhat changes in a view when you edit it?\u201c', slices)).toBe(
      'What changes in a view when you edit it?'
    )
    expect(cleanCue('"What changes in a view when you edit it"?', slices)).toBe(
      'What changes in a view when you edit it?'
    )
  })
})

describe('keyWords', () => {
  it('lower-cases, keeps 3+ letters or digits and drops stop words', () => {
    expect(keyWords('The Cat and 42 of Dogs, что это 7?')).toEqual(new Set(['cat', 'dogs']))
  })
})

describe('parseCues', () => {
  const asked = new Map<number, { name: string | null; text: string }>([
    [1, slices],
    [2, { name: null, text: 'Broadcasting aligns array shapes from the trailing dimension' }]
  ])

  it('reads the cues for the ids asked about', () => {
    const raw =
      'Here you go.\n```json\n{"cues":[{"id":1,"cue":"What happens to the original array when you change a basic slice of it?"},' +
      '{"id":2,"cue":"How does broadcasting decide which dimensions of two arrays line up?"}]}\n```'
    const r = parseCues(raw, asked)
    expect(r.ok).toBe(true)
    if (r.ok) expect([...r.value.keys()]).toEqual([1, 2])
  })

  it('drops ids not asked, repeats and bad cues', () => {
    const raw = JSON.stringify({
      cues: [
        { id: 1, cue: 'What happens to the original array when you change a basic slice of it?' },
        { id: 1, cue: 'Why does editing a view change the array it came from?' },
        { id: 9, cue: 'Why does editing a view change the array it came from?' },
        { id: 2, cue: 'Explain how broadcasting lines up dimensions.' }
      ]
    })
    const r = parseCues(raw, asked)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect([...r.value.keys()]).toEqual([1])
      expect(r.value.get(1)).toBe(
        'What happens to the original array when you change a basic slice of it?'
      )
    }
  })

  it('accepts an id sent as a string, not a fraction', () => {
    const q = 'Why does editing a view change the array it came from?'
    const r = parseCues(
      JSON.stringify({
        cues: [
          { id: '1', cue: q },
          { id: 1.5, cue: q }
        ]
      }),
      asked
    )
    expect(r.ok && [...r.value.keys()]).toEqual([1])
  })

  it('finds json in prose without a fence', () => {
    const q = 'Why does editing a view change the array it came from?'
    const r = parseCues(
      `Here are the cues: {"cues":[{"id":1,"cue":"${q}"}]} Hope this helps.`,
      asked
    )
    expect(r.ok && r.value.get(1)).toBe(q)
  })

  it('no readable json', () => {
    expect(parseCues('Sorry, I cannot.', asked).ok).toBe(false)
    expect(parseCues('{ "cues": "x" }', asked).ok).toBe(false)
    const r = parseCues('{}', asked)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.value.size).toBe(0)
  })
})
