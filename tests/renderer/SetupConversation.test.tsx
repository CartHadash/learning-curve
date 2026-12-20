// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { SetupConversation } from '../../src/renderer/src/setup/SetupConversation'
import type { Check, Message, Session, TurnState } from '../../src/core/types'
import type { ProfileView, SessionView, TurnUpdate } from '../../src/shared/ipc'

// Made-up data only.
const session = {
  id: 'setup-1',
  kind: 'setup',
  title: 'Getting to know you',
  goal: '',
  phase: 'probing',
  model: 'sonnet',
  effort: 'high'
} as unknown as Session

const msg = (seq: number, role: Message['role'], markdown: string): Message => ({
  id: `m${seq}`,
  sessionId: session.id,
  seq,
  role,
  markdown,
  createdAt: ''
})
const question = (seq: number, prompt: string, options?: string[], answer?: string): Check => ({
  id: `c${seq}`,
  sessionId: session.id,
  messageSeq: seq,
  kind: 'question',
  prompt,
  ...(options ? { options } : {}),
  ...(answer ? { answer: { text: answer }, answeredAt: '' } : {}),
  createdAt: ''
})
const idle: TurnState = { sessionId: session.id, status: 'idle', pendingCheckId: null }

const profileOf = (subjects: ProfileView['subjects'], examDate: string | null): ProfileView => ({
  origin: 'setup',
  programmeKind: 'a-level',
  ib: false,
  subjects,
  examDate,
  persona: 'guided'
})

let view: SessionView
let profile: ProfileView
let invoke: ReturnType<typeof vi.fn>
let push: (u: Omit<TurnUpdate, 'sessionId'> & { sessionId?: string }) => Promise<void>
let pathFor: ReturnType<typeof vi.fn<(f: File) => string>>
let onDone: ReturnType<typeof vi.fn<() => void>>
let onSignIn: ReturnType<typeof vi.fn<(finished: boolean, chooseAi?: boolean) => void>>

const viewOf = (over: Partial<SessionView>): SessionView => ({
  session,
  messages: [],
  checks: [],
  turn: idle,
  sideThreads: [],
  demos: [],
  sources: [],
  pageRefs: [],
  graphRun: null,
  problems: [],
  project: null,
  ...over
})

const settle = async (): Promise<void> => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 40))
  })
}

beforeEach(() => {
  view = viewOf({})
  profile = profileOf(
    [{ name: 'Chemistry', level: 'A2', subjectId: 's1', colour: '#2f7d4f' }],
    null
  )
  onDone = vi.fn<() => void>()
  onSignIn = vi.fn<(finished: boolean, chooseAi?: boolean) => void>()
  pathFor = vi.fn<(f: File) => string>((f) => `/Users/sam/Documents/${f.name}`)
  invoke = vi.fn(async (channel: string, p: { path?: string }) => {
    switch (channel) {
      case 'sessions:get':
        return view
      case 'profile:get':
        return profile
      case 'personas:list':
        return {
          defaultId: 'guided',
          entries: [
            { id: 'guided', name: 'Step by step', description: '' },
            { id: 'socratic', name: 'Socratic', description: '' }
          ]
        }
      case 'setup:add-file':
        return { fileId: 7, name: (p.path ?? '').split('/').pop() }
      case 'files:pick-sources':
        return ['/Users/sam/Documents/Biology course guide.pdf']
      default:
        return undefined
    }
  })
  let listener: (u: TurnUpdate) => void = () => undefined
  push = async (u) => {
    await act(async () => listener({ sessionId: session.id, ...u } as TurnUpdate))
  }
  const on = vi.fn((event: string, cb: (u: TurnUpdate) => void) => {
    if (event === 'turn:update') {
      const prev = listener
      listener = (u) => {
        prev(u)
        cb(u)
      }
    }
    return () => undefined
  })
  ;(window as unknown as { lc: unknown }).lc = { invoke, on, pathFor }
})
afterEach(cleanup)

const show = async (): Promise<void> => {
  render(<SetupConversation session={session} onDone={onDone} onSignIn={onSignIn} />)
  await settle()
}

describe('SetupConversation', () => {
  it("streams Claude's reply and shows tappable answers", async () => {
    view = viewOf({ turn: { ...idle, status: 'running' } })
    await show()
    await push({ kind: 'message', data: msg(1, 'teacher', '') })
    // Streaming words fade in one by one, each in its own span: read the block's whole text.
    const claude = (): string => document.querySelector('.setup-claude')?.textContent ?? ''
    await push({ kind: 'text-delta', data: { messageId: 'm1', markdown: 'Hi! Nice to' } })
    expect(claude()).toBe('Hi! Nice to')
    await push({
      kind: 'text-delta',
      data: { messageId: 'm1', markdown: 'Hi! Nice to meet you.' }
    })
    expect(claude()).toBe('Hi! Nice to meet you.')
    await push({
      kind: 'check',
      data: question(1, 'What are you studying at the moment?', ['IB Diploma', 'A-levels'])
    })
    expect(screen.getByText('What are you studying at the moment?')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'IB Diploma' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'A-levels' })).toBeTruthy()
  })

  it('tapping an answer sends it', async () => {
    view = viewOf({
      messages: [msg(1, 'teacher', 'Hi! Nice to meet you.')],
      checks: [question(1, 'What are you studying?', ['IB Diploma', 'A-levels'])]
    })
    await show()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'A-levels' }))
    })
    expect(invoke).toHaveBeenCalledWith('turn:answer', {
      sessionId: session.id,
      checkId: 'c1',
      answer: { text: 'A-levels' }
    })
  })

  it('shows an answered question as what was asked and what he said', async () => {
    view = viewOf({
      messages: [msg(1, 'teacher', 'Hi!'), msg(2, 'teacher', 'Lovely.')],
      checks: [
        question(1, 'What are you studying?', ['IB Diploma', 'A-levels'], 'A-levels'),
        question(2, 'Which subjects?')
      ]
    })
    await show()
    expect(screen.getByText('What are you studying?')).toBeTruthy()
    expect(screen.getByText('A-levels')).toBeTruthy()
    // An answered question offers nothing to tap.
    expect(screen.queryByRole('button', { name: 'IB Diploma' })).toBeNull()
  })

  it('the message box sends on Enter', async () => {
    view = viewOf({
      messages: [msg(1, 'teacher', 'Hi!')],
      checks: [question(1, 'Which subjects?')]
    })
    await show()
    const box = screen.getByRole('textbox', { name: 'Your reply' })
    fireEvent.change(box, { target: { value: 'Chemistry and Biology' } })
    await act(async () => {
      fireEvent.keyDown(box, { key: 'Enter' })
    })
    expect(invoke).toHaveBeenCalledWith('turn:message', {
      sessionId: session.id,
      text: 'Chemistry and Biology'
    })
    expect((box as HTMLTextAreaElement).value).toBe('')
  })

  it('Skip for now skips', async () => {
    await show()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
    })
    expect(invoke).toHaveBeenCalledWith('setup:skip', undefined)
    expect(onDone).toHaveBeenCalled()
  })

  it('the summary appears after setup is done and lists every subject in full', async () => {
    view = viewOf({ messages: [msg(1, 'teacher', 'Here is what I have.')] })
    profile = profileOf(
      [
        {
          name: 'Mathematics: analysis and approaches',
          level: 'HL',
          subjectId: 's1',
          colour: '#3b5bdb'
        },
        { name: 'Business Management', level: 'SL', subjectId: 's2', colour: '#c2410c' },
        { name: 'Spanish ab initio', level: null, subjectId: null, colour: null }
      ],
      '2027-05-04'
    )
    await show()
    expect(screen.queryByRole('button', { name: 'Start learning' })).toBeNull()
    await push({ kind: 'setup-done', data: null })
    await settle()
    expect(screen.getByText('Mathematics: analysis and approaches HL')).toBeTruthy()
    expect(screen.getByText('Business Management SL')).toBeTruthy()
    expect(screen.getByText('Spanish ab initio')).toBeTruthy()
    expect(screen.getByText(/Exams in May 2027/)).toBeTruthy()
    expect(screen.getByText(/Style: Step by step/)).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Start learning' }))
    })
    expect(onDone).toHaveBeenCalled()
  })

  it("ignores another conversation's finish", async () => {
    await show()
    await push({ kind: 'setup-done', data: null, sessionId: 'other' })
    await settle()
    expect(screen.queryByRole('button', { name: 'Start learning' })).toBeNull()
  })

  it('a correction after the summary refreshes it', async () => {
    view = viewOf({ messages: [msg(1, 'teacher', 'Here is what I have.')] })
    profile = profileOf([{ name: 'Physics', level: 'HL', subjectId: 's1', colour: null }], null)
    await show()
    await push({ kind: 'setup-done', data: null })
    await settle()
    expect(screen.getByText('Physics HL')).toBeTruthy()
    // He types "Physics is SL"; Claude saves it and finishes again.
    profile = profileOf([{ name: 'Physics', level: 'SL', subjectId: 's1', colour: null }], null)
    await push({ kind: 'setup-done', data: null })
    await settle()
    expect(screen.getByText('Physics SL')).toBeTruthy()
    expect(screen.queryByText('Physics HL')).toBeNull()
  })

  it('a plan problem on the first turn says a Pro or Max plan is needed', async () => {
    view = viewOf({
      turn: {
        ...idle,
        status: 'error',
        error: 'You are signed out of Claude Code.',
        errorCode: 'quota'
      }
    })
    await show()
    expect(screen.getByText(/Learning Curve needs Claude Pro or Max/)).toBeTruthy()
    expect(screen.queryByText('You are signed out of Claude Code.')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Check your sign-in' }))
    })
    expect(onSignIn).toHaveBeenCalledWith(false)
  })

  it('a sign-in problem on a later turn says the same, since a resumed setup skips the check', async () => {
    view = viewOf({
      messages: [msg(1, 'teacher', 'Hi!')],
      checks: [question(1, 'Which subjects?', undefined, 'Chemistry')],
      turn: { ...idle, status: 'error', error: 'Signed out.', errorCode: 'signed-out' }
    })
    await show()
    expect(screen.getByText(/Learning Curve needs Claude Pro or Max/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Check your sign-in' })).toBeTruthy()
  })

  describe('with another AI in use', () => {
    const using = (active: string): void => {
      const base = invoke.getMockImplementation() as (c: string, p: unknown) => Promise<unknown>
      invoke.mockImplementation(async (channel: string, p: unknown) =>
        channel === 'ai:get' ? { active, chosen: active } : base(channel, p)
      )
    }

    it('out of quota shows what the AI said, with Retry and Change AI, not the Claude plan', async () => {
      using('openai')
      view = viewOf({
        messages: [msg(1, 'teacher', 'Hi!')],
        turn: {
          ...idle,
          status: 'error',
          error: 'OpenAI says this account is out of credit.',
          errorCode: 'quota'
        }
      })
      await show()
      expect(screen.getByText('OpenAI says this account is out of credit.')).toBeTruthy()
      expect(screen.queryByText(/Learning Curve needs Claude Pro or Max/)).toBeNull()
      expect(screen.queryByRole('button', { name: 'Check your sign-in' })).toBeNull()
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
      })
      expect(invoke).toHaveBeenCalledWith('turn:retry', { sessionId: session.id })
      fireEvent.click(screen.getByRole('button', { name: 'Change AI' }))
      expect(onSignIn).toHaveBeenCalledWith(false, true)
    })

    it('Claude on his login still says a Pro or Max plan is needed', async () => {
      using('claude-sub')
      view = viewOf({
        turn: { ...idle, status: 'error', error: 'Out of usage.', errorCode: 'quota' }
      })
      await show()
      expect(screen.getByText(/Learning Curve needs Claude Pro or Max/)).toBeTruthy()
      expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Change AI' })).toBeNull()
    })
  })

  it('a refused API key leads back to choosing the AI, not to the sign-in', async () => {
    view = viewOf({
      messages: [msg(1, 'teacher', 'Hi!')],
      turn: { ...idle, status: 'error', error: 'The key was refused.', errorCode: 'key-refused' }
    })
    await show()
    expect(
      screen.getByText('The AI didn’t accept the key. Choose the AI again and check its key.')
    ).toBeTruthy()
    expect(screen.queryByText(/Learning Curve needs Claude Pro or Max/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Check your sign-in' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Change AI' }))
    expect(onSignIn).toHaveBeenCalledWith(false, true)
  })

  it('any other failure shows the usual error with Retry', async () => {
    view = viewOf({
      messages: [msg(1, 'teacher', 'Hi!')],
      turn: { ...idle, status: 'error', error: 'No internet connection.', errorCode: 'network' }
    })
    await show()
    expect(screen.getByText('No internet connection.')).toBeTruthy()
    expect(screen.queryByText(/Learning Curve needs Claude Pro or Max/)).toBeNull()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    })
    expect(invoke).toHaveBeenCalledWith('turn:retry', { sessionId: session.id })
  })

  it('a dropped file is added to the library', async () => {
    view = viewOf({
      messages: [msg(1, 'teacher', 'Got a syllabus?')],
      checks: [question(1, 'Any course guide to share?')]
    })
    await show()
    const file = new File(['%PDF'], 'Chemistry syllabus.pdf', { type: 'application/pdf' })
    const page = document.querySelector('.setup-conversation')!
    await act(async () => {
      fireEvent.dragOver(page, { dataTransfer: { files: [file], types: ['Files'] } })
      fireEvent.drop(page, { dataTransfer: { files: [file], types: ['Files'] } })
    })
    await settle()
    expect(pathFor).toHaveBeenCalledWith(file)
    expect(invoke).toHaveBeenCalledWith('setup:add-file', {
      path: '/Users/sam/Documents/Chemistry syllabus.pdf'
    })
    expect(screen.getByText('Chemistry syllabus.pdf')).toBeTruthy()
    // The next message tells Claude, so it can ask which subject it is for.
    const box = screen.getByRole('textbox', { name: 'Your reply' })
    fireEvent.change(box, { target: { value: 'Here it is' } })
    await act(async () => {
      fireEvent.keyDown(box, { key: 'Enter' })
    })
    expect(invoke).toHaveBeenCalledWith('turn:message', {
      sessionId: session.id,
      text: 'I’ve added Chemistry syllabus.pdf.\n\nHere it is'
    })
    // Said once: the line is not repeated in the message after.
    expect(screen.queryByText('Chemistry syllabus.pdf')).toBeNull()
  })

  it('Add a file picks one from the Mac, and a file alone can be sent', async () => {
    view = viewOf({ messages: [msg(1, 'teacher', 'Got a syllabus?')] })
    await show()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add a file' }))
    })
    await settle()
    expect(invoke).toHaveBeenCalledWith('setup:add-file', {
      path: '/Users/sam/Documents/Biology course guide.pdf'
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    })
    expect(invoke).toHaveBeenCalledWith('turn:message', {
      sessionId: session.id,
      text: 'I’ve added Biology course guide.pdf.'
    })
  })

  it('a file the library refuses says why and is not mentioned', async () => {
    await show()
    invoke.mockImplementationOnce(async () => {
      throw new Error(
        "Error invoking remote method 'setup:add-file': Error: Only PDFs and code or text files can be attached."
      )
    })
    const file = new File(['x'], 'photo.png', { type: 'image/png' })
    await act(async () => {
      fireEvent.drop(document.querySelector('.setup-conversation')!, {
        dataTransfer: { files: [file], types: ['Files'] }
      })
    })
    await settle()
    expect(screen.getByRole('alert').textContent).toBe(
      'Only PDFs and code or text files can be attached.'
    )
    expect(screen.getByRole('button', { name: 'Send' }).hasAttribute('disabled')).toBe(true)
  })
})
