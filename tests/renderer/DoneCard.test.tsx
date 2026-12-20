// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { DoneCard } from '../../src/renderer/src/lesson/DoneCard'
import type { DoneCard as Card } from '../../src/core/project/project'

afterEach(cleanup)

const card: Card = {
  title: 'A short documentary script on a made-up town',
  points: ['Tells the events in order', 'Uses two sources', 'About five minutes read aloud'],
  agreed: false,
  version: 1
}

describe('DoneCard', () => {
  it('shows the heading, the title and every point as a list', () => {
    render(<DoneCard card={card} />)
    expect(screen.getByRole('heading', { name: 'What done looks like' })).toBeTruthy()
    expect(screen.getByText(card.title)).toBeTruthy()
    const items = screen.getAllByRole('listitem').map((li) => li.textContent)
    expect(items).toEqual(card.points)
  })

  it('a proposal invites changes in the chat and is not marked agreed', () => {
    render(<DoneCard card={card} />)
    expect(screen.queryByText('Agreed')).toBeNull()
    expect(screen.getByText(/change it in the chat/i)).toBeTruthy()
  })

  it('an agreed card says Agreed', () => {
    render(<DoneCard card={{ ...card, agreed: true, version: 2 }} />)
    expect(screen.getByText('Agreed')).toBeTruthy()
    expect(screen.queryByText('Changed')).toBeNull()
  })

  it('a card changed after it was agreed says Changed', () => {
    render(<DoneCard card={{ ...card, agreed: false, changed: true, version: 3 }} />)
    expect(screen.getByText('Changed')).toBeTruthy()
  })

  it('a changed card he agrees to again says both', () => {
    render(<DoneCard card={{ ...card, agreed: true, changed: true, version: 3 }} />)
    expect(screen.getByText('Changed')).toBeTruthy()
    expect(screen.getByText('Agreed')).toBeTruthy()
  })
})
