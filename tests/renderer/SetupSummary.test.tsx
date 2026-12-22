// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { makeI18n } from '../../src/shared/i18n'
import { SetupSummary } from '../../src/renderer/src/setup/SetupSummary'
import type { ProfileView } from '../../src/shared/ipc'

afterEach(cleanup)

// Made-up data only.
const profile = (over: Partial<ProfileView> = {}): ProfileView => ({
  origin: 'setup',
  programmeKind: 'ib',
  ib: true,
  subjects: [
    { name: 'Physics', level: 'HL', subjectId: 'physics', colour: '#3b5bdb' },
    {
      name: 'Mathematics: analysis and approaches',
      level: 'SL',
      subjectId: 'maths-aa',
      colour: '#c2410c'
    },
    { name: 'Film', level: null, subjectId: null, colour: null }
  ],
  examDate: '2027-05-04',
  persona: 'guided',
  ...over
})

describe('SetupSummary', () => {
  it('lists every subject in full, with its level and its colour', () => {
    render(<SetupSummary profile={profile()} personaName="Step by step" onStart={() => {}} />)
    const chips = [...document.querySelectorAll('.setup-subject')]
    expect(chips.map((c) => c.textContent)).toEqual([
      'Physics HL',
      'Mathematics: analysis and approaches SL',
      'Film'
    ])
    const dots = [...document.querySelectorAll<HTMLElement>('.setup-subject-dot')]
    expect(dots[0].style.getPropertyValue('--dot')).toBe('#3b5bdb')
    // A subject still without a colour gets the quiet one, never nothing.
    expect(dots[2].style.getPropertyValue('--dot')).toBe('')
  })

  it('says when the exams are and the tutoring style', () => {
    render(<SetupSummary profile={profile()} personaName="Step by step" onStart={() => {}} />)
    expect(screen.getByText('Exams in May 2027 · Style: Step by step')).toBeTruthy()
    expect(screen.getByText('Anything to change? Just say it.')).toBeTruthy()
  })

  it('leaves the exams out when there is no date, and the style when there is none', () => {
    render(
      <SetupSummary profile={profile({ examDate: null })} personaName={null} onStart={() => {}} />
    )
    expect(screen.queryByText(/Exams in/)).toBeNull()
    expect(screen.queryByText(/Style:/)).toBeNull()
  })

  it('Start learning starts', () => {
    const onStart = vi.fn()
    render(<SetupSummary profile={profile()} personaName="Step by step" onStart={onStart} />)
    fireEvent.click(screen.getByRole('button', { name: 'Start learning' }))
    expect(onStart).toHaveBeenCalled()
  })

  it('speaks Russian', () => {
    render(
      <I18nextProvider i18n={makeI18n('ru')}>
        <SetupSummary profile={profile()} personaName="Шаг за шагом" onStart={() => {}} />
      </I18nextProvider>
    )
    expect(screen.getByRole('button', { name: 'Начать учиться' })).toBeTruthy()
    expect(screen.getByText(/май 2027/)).toBeTruthy()
  })
})

describe('SetupSummary: a level already in the name (0.3.1)', () => {
  it('is not said twice', () => {
    const subjects = [{ name: 'Maths AA HL', level: 'HL', subjectId: null, colour: null }]
    render(<SetupSummary profile={profile({ subjects })} personaName={null} onStart={() => {}} />)
    expect(document.querySelector('.setup-subject')!.textContent).toBe('Maths AA HL')
  })
})
