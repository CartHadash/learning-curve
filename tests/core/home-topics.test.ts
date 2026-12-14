import { describe, expect, it } from 'vitest'
import { TOPICS, topicColour } from '../../src/core/home/topics'

// Made-up subjects only.
const subjects = [
  { name: 'Math AA HL', colour: '#123456' },
  { name: 'CS', colour: '#654321' },
  { name: 'Business Management', colour: '#abcdef' },
  { name: 'Spanish B', colour: '#0a0b0c' },
  { name: 'Physics', colour: '#111111' }
]

describe('topicColour', () => {
  it('takes the colour of his matching subject', () => {
    expect(topicColour('maths', subjects)).toBe('#123456')
    expect(topicColour('computing', subjects)).toBe('#654321')
    expect(topicColour('economics', subjects)).toBe('#abcdef')
    expect(topicColour('languages', subjects)).toBe('#0a0b0c')
    expect(topicColour('physics', subjects)).toBe('#111111')
  })

  it('gives none when no subject matches', () => {
    expect(topicColour('biology', [])).toBeNull()
    expect(topicColour('biology', subjects)).toBeNull()
  })

  it('does not take a colourless subject', () => {
    expect(topicColour('maths', [{ name: 'Maths', colour: '' }])).toBeNull()
  })

  it('has thirteen topics', () => {
    expect(TOPICS).toHaveLength(13)
  })
})
