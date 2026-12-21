// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LessonView } from '../../src/renderer/src/lesson/LessonView'
import type { Check, Message, MessageRole, PlanNode, Session } from '../../src/core/types'
import type { SessionView } from '../../src/shared/ipc'
import {
  FirstRunContext,
  type FirstRunValue
} from '../../src/renderer/src/first-run/FirstRunContext'

afterEach(cleanup)

// A made-up lesson on quadratics.
const msg = (seq: number, role: MessageRole, markdown: string): Message => ({
  id: `m${seq}`,
  sessionId: 's1',
  seq,
  role,
  markdown,
  createdAt: ''
})
const check = (seq: number, nodeId: string | undefined, answered: boolean): Check => ({
  id: `c${seq}`,
  sessionId: 's1',
  messageSeq: seq,
  kind: 'choice',
  nodeId,
  prompt: `Question ${seq}`,
  options: ['Yes', 'No'],
  correctIndex: 0,
  ...(answered ? { answer: { choiceIndex: 0 }, verdict: 'correct' as const, answeredAt: '' } : {}),
  createdAt: ''
})
const plan = (current: string, allDone = false): PlanNode[] =>
  [
    ['n1', 'What a quadratic looks like'],
    ['n2', 'The vertex'],
    ['n3', 'Roots']
  ].map(([id, title]) => ({
    id,
    title,
    dependsOn: [],
    status: allDone || id < current ? 'done' : id === current ? 'current' : 'todo'
  }))
const session = (over: Partial<Session> = {}): Session => ({
  id: 's1',
  title: 'Quadratic graphs',
  goal: 'quadratics',
  phase: 'teaching',
  sdkSessionId: 'x',
  probe: null,
  plan: plan('n1'),
  currentNodeId: 'n1',
  model: 'sonnet',
  effort: 'high',
  kind: 'lesson',
  targets: [],
  createdAt: '',
  updatedAt: '',
  ...over
})
const base = [
  msg(1, 'learner', 'Teach me quadratics'),
  msg(2, 'teacher', 'What do you already know about parabolas?'),
  msg(3, 'divider', 'planning'),
  msg(4, 'teacher', 'Here is the route.'),
  msg(5, 'divider', 'teaching'),
  msg(6, 'teacher', 'A quadratic draws a U shape called a parabola.')
]
const view = (over: Partial<SessionView>): SessionView => ({
  session: session(),
  messages: base,
  checks: [check(2, undefined, true), check(6, 'n1', false)],
  turn: { sessionId: 's1', status: 'idle', error: null } as unknown as SessionView['turn'],
  sideThreads: [],
  demos: [],
  sources: [],
  pageRefs: [],
  graphRun: null,
  problems: [],
  project: null,
  ...over
})

let current: SessionView
type Listener = (u: { sessionId: string; kind: string; data: unknown }) => void
let fire: Listener | null = null
/** Every 'turn:update' listener, as the real bridge keeps them all (the usage ring listens too). */
let listeners: Listener[] = []
beforeEach(() => {
  current = view({})
  fire = null
  listeners = []
  ;(window as unknown as { lc: unknown }).lc = {
    invoke: vi.fn(async (channel: string) => {
      if (channel === 'sessions:get') return current
      if (channel === 'personas:list')
        return {
          defaultId: 'guided|balanced',
          practiceDefaultId: 'coach|calm',
          entries: [
            { id: 'guided', name: 'Guided', description: 'd', builtIn: true },
            { id: 'socratic', name: 'Socratic', description: 'd', builtIn: true }
          ],
          shapes: [
            { id: 'balanced', name: 'Balanced', description: 'd' },
            { id: 'quick', name: 'Quick', description: 'd' }
          ],
          markers: [{ id: 'coach', name: 'Coach', description: 'd' }],
          paces: [{ id: 'calm', name: 'Calm', description: 'd' }],
          roles: [
            { id: 'mentor', name: 'Mentor', description: 'd' },
            { id: 'client', name: 'Client', description: 'd' }
          ],
          projectDefaultId: 'role:mentor'
        }
      if (channel === 'sessions:set-options') return current.session
      if (channel === 'inbox:list') return { items: [], pending: [], newCount: 0, papers: [] }
      return undefined
    }),
    on: vi.fn((_e: string, cb: Listener) => {
      listeners.push(cb)
      fire = (u) => listeners.forEach((l) => l(u))
      return () => {
        listeners = listeners.filter((l) => l !== cb)
      }
    })
  }
})

const update = async (next: SessionView): Promise<void> => {
  current = next
  await act(async () => {
    fire?.({ sessionId: 's1', kind: 'phase', data: null })
    await new Promise((r) => setTimeout(r, 400))
  })
}

describe('visuals in the lesson', () => {
  const made = (over: object): SessionView['demos'][number] => ({
    id: 'd',
    sessionId: 's1',
    messageSeq: 4,
    shownSeq: null,
    title: 'T',
    brief: 'b',
    status: 'pending',
    createdAt: '',
    ...over
  })
  it('a planned one has no card until it is shown, then sits under the message that showed it', async () => {
    current = view({
      demos: [
        made({ id: 'a', nodeId: 'n1', title: 'Shown one', shownSeq: 6 }),
        made({ id: 'b', nodeId: 'n2', title: 'Waiting one' }),
        made({ id: 'c', nodeId: 'n3', title: 'Failed one', status: 'error' })
      ]
    })
    render(<LessonView sessionId="s1" />)
    const card = await screen.findByText('Shown one')
    expect(card.closest('[data-seq]')!.getAttribute('data-seq')).toBe('6')
    expect(screen.queryByText('Waiting one')).toBeNull()
    expect(screen.queryByText('Failed one')).toBeNull()
    // The tree opens the plan, where every step is named.
    fireEvent.click(screen.getByRole('button', { name: 'The plan' }))
    const marked = [...document.querySelectorAll('.lesson-map .map-step')].map((li) =>
      li.textContent!.includes('with a visual')
    )
    // The one that could not be made promises nothing.
    expect(marked.slice(0, 3)).toEqual([true, true, false])
  })

  it('still shows when the teacher wrote nothing more after asking for it', async () => {
    current = view({
      messages: [...base, msg(7, 'teacher', '')],
      demos: [made({ nodeId: 'n1', title: 'On its own', shownSeq: 7 })]
    })
    render(<LessonView sessionId="s1" />)
    const card = await screen.findByText('On its own')
    expect(card.closest('[data-seq]')!.getAttribute('data-seq')).toBe('7')
  })

  it('waits for the words while the teacher is still writing', async () => {
    current = view({
      messages: [...base, msg(7, 'teacher', '')],
      demos: [made({ nodeId: 'n1', title: 'On its own', shownSeq: 7 })],
      turn: { sessionId: 's1', status: 'running', pendingCheckId: null }
    })
    render(<LessonView sessionId="s1" />)
    await screen.findByText('A quadratic draws a U shape called a parabola.')
    expect(screen.queryByText('On its own')).toBeNull()
  })

  describe('one that finishes while he is elsewhere', () => {
    const note = (): HTMLElement | null => screen.queryByRole('button', { name: /visual is ready/ })
    /** Scrolls the card into or out of view. */
    let see: (inView: boolean) => void = () => undefined
    beforeEach(() => {
      see = () => undefined
      vi.stubGlobal(
        'IntersectionObserver',
        class {
          constructor(cb: (e: Array<{ isIntersecting: boolean }>) => void) {
            see = (isIntersecting) => act(() => cb([{ isIntersecting }]))
          }
          observe = vi.fn()
          disconnect = vi.fn()
        }
      )
      Element.prototype.scrollIntoView = vi.fn()
    })
    afterEach(() => vi.unstubAllGlobals())
    const finish = (d: SessionView['demos'][number]): void =>
      act(() => fire?.({ sessionId: 's1', kind: 'demo', data: { ...d, status: 'done' } }))
    const open = async (d: SessionView['demos'][number], over = {}): Promise<void> => {
      current = view({ demos: [d], ...over })
      render(<LessonView sessionId="s1" />)
      await screen.findByText('A quadratic draws a U shape called a parabola.')
    }

    it('says so by the message box; pressing it goes there', async () => {
      const d = made({ shownSeq: 6 })
      await open(d)
      see(false)
      expect(note()).toBeNull()
      finish(d)
      fireEvent.click(note()!)
      const card = document.querySelector('.demo-card')!
      expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts).toContain(card)
      expect(document.activeElement).toBe(card)
      expect(note()).toBeNull()
    })

    it('stops saying so once he scrolls there himself', async () => {
      const d = made({ shownSeq: 6 })
      await open(d)
      see(false)
      finish(d)
      expect(note()).not.toBeNull()
      see(true)
      expect(note()).toBeNull()
    })

    it('says nothing when he is looking at it, or when it is not in the lesson yet', async () => {
      const d = made({ shownSeq: 6 })
      await open(d)
      see(true)
      finish(d)
      expect(note()).toBeNull()
      cleanup()
      const planned = made({ nodeId: 'n2' })
      await open(planned)
      finish(planned)
      expect(note()).toBeNull()
    })

    it('unfolds the step it belongs to', async () => {
      const d = made({ shownSeq: 6 })
      current = view({
        demos: [d],
        session: session({ plan: plan('n2'), currentNodeId: 'n2' }),
        messages: [...base, msg(7, 'teacher', 'The vertex is the turning point.')],
        checks: [check(2, undefined, true), check(6, 'n1', true), check(7, 'n2', false)]
      })
      render(<LessonView sessionId="s1" />)
      await screen.findByText('The vertex is the turning point.')
      expect(document.querySelector('.demo-card')).toBeNull()
      finish(d)
      fireEvent.click(note()!)
      expect(document.activeElement).toBe(document.querySelector('.demo-card'))
    })
  })
})

describe('a project in the lesson', () => {
  const doneCard = {
    title: 'A made-up weather station',
    points: ['Reads the temperature', 'Shows it every minute', 'Never crashes'],
    agreed: true,
    version: 2,
    seq: 6
  }
  it('shows the done card under the message it was set on, and pinned in the plan', async () => {
    current = view({
      project: { isProject: true, doneCard, scope: null, offer: 'none' }
    })
    render(<LessonView sessionId="s1" />)
    const title = await screen.findByText('A made-up weather station')
    expect(title.closest('[data-seq]')!.getAttribute('data-seq')).toBe('6')
    expect(screen.getByText('Agreed')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'The plan' }))
    const pinned = document.querySelector('.lesson-map .done-card')!
    expect(pinned.textContent).toContain('Never crashes')
  })

  it('a lesson that is not a project has no card', async () => {
    current = view({ project: { isProject: false, doneCard: null, scope: null, offer: 'none' } })
    render(<LessonView sessionId="s1" />)
    await screen.findAllByText(/parabola/)
    expect(document.querySelector('.done-card')).toBeNull()
  })
})

describe('LessonView', () => {
  it('shows the progress bar and only the current step; earlier steps are tick lines', async () => {
    current = view({
      session: session({ plan: plan('n2'), currentNodeId: 'n2' }),
      messages: [...base, msg(7, 'teacher', 'The vertex is the turning point.')],
      checks: [check(2, undefined, true), check(6, 'n1', true), check(7, 'n2', false)]
    })
    render(<LessonView sessionId="s1" />)
    expect(await screen.findByText('Step 2 of 3 · The vertex')).toBeTruthy()
    expect(screen.getByText('The vertex is the turning point.')).toBeTruthy()
    expect(screen.queryByText('A quadratic draws a U shape called a parabola.')).toBeNull()
    expect(screen.queryByText('What do you already know about parabolas?')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /1\. What a quadratic looks like/ }))
    expect(screen.getByText('A quadratic draws a U shape called a parabola.')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Finding out what you knew/ })).toBeTruthy()
  })

  it('a right answer in the step he is on widens the glow of the dot on the curve', async () => {
    const wrong = { ...check(8, 'n2', true), verdict: 'incorrect' as const }
    current = view({
      session: session({ plan: plan('n2'), currentNodeId: 'n2' }),
      messages: [...base, msg(7, 'teacher', 'The vertex is the turning point.')],
      // One right answer in an earlier step, one right and one wrong in this one, one open.
      checks: [check(6, 'n1', true), check(7, 'n2', true), wrong, check(9, 'n2', false)]
    })
    render(<LessonView sessionId="s1" />)
    await screen.findByText('Step 2 of 3 · The vertex')
    const dot = document.querySelector<HTMLElement>('.lesson-top .curve-dot')!
    expect(dot.style.getPropertyValue('--rights')).toBe('1')
  })

  it('finishing a lesson while it is open leaves a pour for the start screen', async () => {
    const { takePour } = await import('../../src/renderer/src/home/pour')
    takePour()
    current = view({ session: session({ plan: plan('n3'), currentNodeId: 'n3' }) })
    render(<LessonView sessionId="s1" />)
    await screen.findByText('Step 3 of 3 · Roots')
    expect(takePour()).toBe(false)
    await update(
      view({ session: session({ phase: 'done', plan: plan('n3', true), currentNodeId: null }) })
    )
    expect(takePour()).toBe(true)
    // Asking takes the note: it pours once.
    expect(takePour()).toBe(false)
  })

  it('opening a lesson that was already finished pours nothing', async () => {
    const { takePour } = await import('../../src/renderer/src/home/pour')
    takePour()
    current = view({
      session: session({ phase: 'done', plan: plan('n3', true), currentNodeId: null })
    })
    render(<LessonView sessionId="s1" />)
    await screen.findByText('All three steps done')
    expect(takePour()).toBe(false)
  })

  it('a finished lesson names the ideas it added, and each opens the graph', async () => {
    const invoke = window.lc.invoke as ReturnType<typeof vi.fn>
    const base = invoke.getMockImplementation() as (c: string, r?: unknown) => Promise<unknown>
    invoke.mockImplementation(async (channel: string, req?: unknown) =>
      channel === 'graph:list'
        ? { items: [{ id: 7, name: 'Vertex form', text: 'A parabola has a vertex.' }], total: 1 }
        : base(channel, req)
    )
    current = view({
      session: session({ phase: 'done', plan: plan('n3', true), currentNodeId: null }),
      graphRun: {
        kind: 'session',
        sourceId: 's1',
        status: 'done',
        added: 1,
        reused: 0,
        error: null,
        ranAt: 't'
      }
    })
    const onOpenGraph = vi.fn()
    const { container } = render(<LessonView sessionId="s1" onOpenGraph={onOpenGraph} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Vertex form' }))
    expect(onOpenGraph).toHaveBeenCalledWith('s1')
    // The choices to go on sit where the message box sits.
    expect(container.querySelector('.composer.lesson-continue')).toBeTruthy()
  })

  it('holds the step he answered until he presses Next step', async () => {
    render(<LessonView sessionId="s1" />)
    expect(await screen.findByText('A quadratic draws a U shape called a parabola.')).toBeTruthy()
    await update(
      view({
        session: session({ plan: plan('n2'), currentNodeId: 'n2' }),
        messages: [...base, msg(7, 'teacher', 'Right. The vertex is the turning point.')],
        checks: [check(2, undefined, true), check(6, 'n1', true), check(7, 'n2', false)]
      })
    )
    // The new step is ready but doesn't jump in under him.
    expect(screen.getByText('A quadratic draws a U shape called a parabola.')).toBeTruthy()
    expect(screen.queryByText('Right. The vertex is the turning point.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Next step →' }))
    expect(screen.getByText('Right. The vertex is the turning point.')).toBeTruthy()
    expect(screen.queryByText('A quadratic draws a U shape called a parabola.')).toBeNull()
  })

  it('a repaired step keeps all its turns together', async () => {
    current = view({
      messages: [...base, msg(7, 'teacher', 'Let me put it another way.')],
      checks: [check(2, undefined, true), check(6, 'n1', true), check(7, 'n1', false)]
    })
    render(<LessonView sessionId="s1" />)
    expect(await screen.findByText('Let me put it another way.')).toBeTruthy()
    expect(screen.getByText('A quadratic draws a U shape called a parabola.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Next step →' })).toBeNull()
  })

  it('a finished lesson shows the recap without opening anything', async () => {
    current = view({
      session: session({ phase: 'done', plan: plan('n3', true), currentNodeId: null }),
      messages: [...base, msg(7, 'note', 'You can now sketch any quadratic.')],
      checks: [check(2, undefined, true), check(6, 'n1', true)]
    })
    render(<LessonView sessionId="s1" />)
    expect(await screen.findByText('You can now sketch any quadratic.')).toBeTruthy()
    expect(screen.getByText('All three steps done')).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: 'Message to your teacher' })).toBeNull()
  })

  it('a lesson that is still finding out what he knows shows those messages', async () => {
    current = view({
      session: session({ phase: 'probing', plan: null, currentNodeId: null }),
      messages: base.slice(0, 2),
      checks: [check(2, undefined, false)]
    })
    render(<LessonView sessionId="s1" />)
    expect(await screen.findByText('What do you already know about parabolas?')).toBeTruthy()
    await waitFor(() => expect(screen.getByText('Finding out what you know')).toBeTruthy())
  })

  it('labels his own messages from the dictionary, not the stylesheet', async () => {
    current = view({
      session: session({ phase: 'probing', plan: null, currentNodeId: null }),
      messages: [...base.slice(0, 2), msg(3, 'learner', 'I know the vertex form')],
      checks: []
    })
    render(<LessonView sessionId="s1" />)
    const mine = (await screen.findByText('I know the vertex form')).closest('.learner-message')
    expect((mine as HTMLElement).style.getPropertyValue('--learner-label')).toBe('"You"')
  })

  it('Inbox photos picked from the paperclip land on the question already on screen', async () => {
    const mathCheck: Check = { ...check(6, 'n1', false), kind: 'math', options: undefined }
    current = view({ checks: [check(2, undefined, true), mathCheck] })
    const item = {
      id: 9,
      folder: 'telegram',
      kind: 'photos',
      subjectId: null,
      status: 'new',
      createdAt: Date.now(),
      note: null,
      files: [{ path: '/in/a.jpg', upload: '/data/uploads/2026-12/a.jpg', addedAt: 0 }]
    }
    const invoke = window.lc.invoke as ReturnType<typeof vi.fn>
    invoke.mockImplementation(async (channel: string) => {
      if (channel === 'sessions:get') return current
      if (channel === 'inbox:list') return { items: [item], pending: [], newCount: 1, papers: [] }
      if (channel === 'inbox:use') return item
      return undefined
    })
    render(<LessonView sessionId="s1" />)
    expect(await screen.findByText('A quadratic draws a U shape called a parabola.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Attach photos or a file' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: /1 photo/ }))
    const thumb = (await screen.findByAltText('Photo 1 of your working')) as HTMLImageElement
    expect(thumb.getAttribute('src')).toBe('lc-photo://upload/2026-12/a.jpg')
  })

  it('sending a message while a step is held moves on, so his message and the reply are seen', async () => {
    render(<LessonView sessionId="s1" />)
    expect(await screen.findByText('A quadratic draws a U shape called a parabola.')).toBeTruthy()
    await update(
      view({
        session: session({ plan: plan('n2'), currentNodeId: 'n2' }),
        messages: [...base, msg(7, 'teacher', 'Right. The vertex is the turning point.')],
        checks: [check(2, undefined, true), check(6, 'n1', true), check(7, 'n2', false)]
      })
    )
    expect(screen.getByRole('button', { name: 'Next step →' })).toBeTruthy()
    const box = screen.getByRole('textbox', { name: 'Message to your teacher' })
    fireEvent.change(box, { target: { value: 'Why the vertex?' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(screen.getByText('Right. The vertex is the turning point.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Next step →' })).toBeNull()
  })

  it('after going back to an earlier step, the later steps are still there as lines', async () => {
    current = view({
      session: session({ plan: plan('n1'), currentNodeId: 'n1' }),
      messages: [
        ...base,
        msg(7, 'teacher', 'The vertex is the turning point.'),
        msg(8, 'teacher', 'Back to the shape for a moment.')
      ],
      checks: [
        check(2, undefined, true),
        check(6, 'n1', true),
        check(7, 'n2', true),
        check(8, 'n1', false)
      ]
    })
    render(<LessonView sessionId="s1" />)
    expect(await screen.findByText('Back to the shape for a moment.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /2\. The vertex/ }))
    expect(screen.getByText('The vertex is the turning point.')).toBeTruthy()
  })

  it('Next step brings the top of the new step into view', async () => {
    const scrolled = vi.fn()
    Element.prototype.scrollIntoView = scrolled
    render(<LessonView sessionId="s1" />)
    expect(await screen.findByText('A quadratic draws a U shape called a parabola.')).toBeTruthy()
    await update(
      view({
        session: session({ plan: plan('n2'), currentNodeId: 'n2' }),
        messages: [...base, msg(7, 'teacher', 'Right. The vertex is the turning point.')],
        checks: [check(2, undefined, true), check(6, 'n1', true), check(7, 'n2', false)]
      })
    )
    scrolled.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Next step →' }))
    await waitFor(() =>
      expect(scrolled).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' })
    )
    expect((scrolled.mock.contexts[0] as Element).classList.contains('lesson-step')).toBe(true)
  })

  it("the lesson's subject colour reaches everything in it, so plots draw in it", async () => {
    const { container } = render(<LessonView sessionId="s1" colour="#A78BFA" />)
    await screen.findByText('A quadratic draws a U shape called a parabola.')
    const root = container.querySelector<HTMLElement>('.lesson')!
    expect(root.style.getPropertyValue('--subject')).toBe('#A78BFA')
  })
})

describe('LessonView text size', () => {
  it('starts at Medium, and the More menu no longer holds the size (Settings › Appearance does)', async () => {
    const { container } = render(<LessonView sessionId="s1" />)
    const root = (): HTMLElement => container.querySelector('.lesson') as HTMLElement
    await waitFor(() => expect(root().dataset.size).toBe('medium'))
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    expect(screen.queryByRole('radiogroup', { name: 'Text size' })).toBeNull()
  })

  it('uses the size he chose before', async () => {
    const invoke = window.lc.invoke as ReturnType<typeof vi.fn>
    const base = invoke.getMockImplementation() as (c: string, r?: unknown) => Promise<unknown>
    invoke.mockImplementation(async (channel: string, req?: unknown) =>
      channel === 'settings:lesson-size' ? 'small' : base(channel, req)
    )
    const { container } = render(<LessonView sessionId="s1" />)
    await waitFor(() =>
      expect((container.querySelector('.lesson') as HTMLElement).dataset.size).toBe('small')
    )
  })
})

describe('LessonView attach errors', () => {
  it('says why a file could not be attached', async () => {
    const invoke = window.lc.invoke as ReturnType<typeof vi.fn>
    const base = invoke.getMockImplementation() as (c: string, r?: unknown) => Promise<unknown>
    invoke.mockImplementation(async (channel: string, req?: unknown) => {
      if (channel === 'files:pick-sources') return ['/Users/him/app.exe']
      if (channel === 'lesson-sources:add')
        throw new Error(
          "Error invoking remote method 'lesson-sources:add': Error: Only PDFs and code or text files can be attached."
        )
      return base(channel, req)
    })
    render(<LessonView sessionId="s1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Attach photos or a file' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Files' }))
    expect(await screen.findByText(/Only PDFs and code or text files can be attached/)).toBeTruthy()
  })
})

describe('LessonView live replies (leftovers 2026-12-03)', () => {
  const running = {
    sessionId: 's1',
    status: 'running',
    error: null
  } as unknown as SessionView['turn']

  it('the reply streaming now fades in from its first word', async () => {
    current = view({ turn: running, checks: [check(2, undefined, true)] })
    const { container } = render(<LessonView sessionId="s1" />)
    await screen.findByText(/parabola/)
    expect(container.querySelector('[data-seq="6"] .w-new')).not.toBeNull()
  })

  it('a finished reply whose check he answered stays still while the next one is thinking', async () => {
    current = view({ turn: running, checks: [check(2, undefined, true), check(6, 'n1', true)] })
    const { container } = render(<LessonView sessionId="s1" />)
    await screen.findByText(/parabola/)
    expect(container.querySelector('[data-seq="6"] .w-new')).toBeNull()
  })
})

describe('LessonView: persona (tutor personas 2026-12-03)', () => {
  it("says once, quietly, when the lesson's persona can't be used", async () => {
    current = view({ session: session({ persona: 'file:gone.md' }) })
    render(<LessonView sessionId="s1" />)
    expect(
      await screen.findByText(
        'The persona “gone.md” can’t be used, so this lesson is taught in Guided.'
      )
    ).toBeTruthy()
  })

  it('a usable persona shows no such line', async () => {
    current = view({ session: session({ persona: 'socratic|quick' }) })
    render(<LessonView sessionId="s1" />)
    await screen.findByText(/parabola/)
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    await waitFor(() => expect(screen.getByRole('button', { name: /^voice/i })).toBeTruthy())
    expect(screen.queryByText(/can’t be used/)).toBeNull()
  })

  it('the persona can be changed mid-lesson from the message box', async () => {
    current = view({ session: session({ persona: 'socratic|quick' }) })
    render(<LessonView sessionId="s1" />)
    // The tutor's settings are behind More, inside the box.
    fireEvent.click(await screen.findByRole('button', { name: 'More' }))
    const pill = await screen.findByRole('button', { name: /^voice/i })
    expect(pill.textContent).toContain('Socratic')
    expect(screen.getByRole('button', { name: /^shape/i }).textContent).toContain('Quick')
    fireEvent.click(pill)
    fireEvent.click(screen.getByRole('option', { name: /Guided/ }))
    expect(window.lc.invoke).toHaveBeenCalledWith(
      'sessions:set-options',
      expect.objectContaining({ sessionId: 's1', persona: 'guided|quick' })
    )
  })
})

describe('LessonView: project roles (2026-12-21)', () => {
  it('a project in a role shows its role in the message box, and no shape', async () => {
    current = view({ session: session({ isProject: true, persona: 'role:client' }) })
    render(<LessonView sessionId="s1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'More' }))
    const pill = await screen.findByRole('button', { name: /^role/i })
    expect(pill.textContent).toContain('Client')
    expect(screen.queryByRole('button', { name: /^shape/i })).toBeNull()
    fireEvent.click(pill)
    fireEvent.click(screen.getByRole('option', { name: /Mentor/ }))
    expect(window.lc.invoke).toHaveBeenCalledWith(
      'sessions:set-options',
      expect.objectContaining({ sessionId: 's1', persona: 'role:mentor' })
    )
  })

  it('a project started before roles keeps its voice and shape', async () => {
    current = view({ session: session({ isProject: true, persona: 'socratic|quick' }) })
    render(<LessonView sessionId="s1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'More' }))
    expect((await screen.findByRole('button', { name: /^voice/i })).textContent).toContain(
      'Socratic'
    )
  })
})

type Invoke = Mock<(channel: string, p?: unknown) => Promise<unknown>>

describe('marking a reply as wrong (mistake log 2026-12-14)', () => {
  it('one press marks it and offers a one-line note; another takes the mark off', async () => {
    const invoke = (window as unknown as { lc: { invoke: Invoke } }).lc.invoke
    const base = invoke.getMockImplementation()!
    invoke.mockImplementation(async (channel: string, p: unknown) => {
      if (channel === 'slips:flagged') return []
      if (channel === 'slips:flag') return { id: 1 }
      if (channel === 'slips:unflag') return undefined
      return base(channel, p)
    })
    render(<LessonView sessionId="s1" />)
    await screen.findByText('A quadratic draws a U shape called a parabola.')
    const flag = screen.getByRole('button', { name: 'Mark this reply as wrong' })
    expect(flag.getAttribute('aria-pressed')).toBe('false')
    await act(async () => {
      fireEvent.click(flag)
    })
    expect(invoke).toHaveBeenCalledWith('slips:flag', { messageId: 'm6' })
    const marked = screen.getByRole('button', { name: 'Mark this reply as wrong' })
    expect(marked.getAttribute('aria-pressed')).toBe('true')
    expect(marked.getAttribute('title')).toMatch(/Marked as wrong/)
    const note = screen.getByRole('textbox', { name: 'What was wrong' })
    fireEvent.change(note, { target: { value: 'A parabola can open downwards too' } })
    fireEvent.keyDown(note, { key: 'Enter' })
    expect(invoke).toHaveBeenCalledWith('slips:flag', {
      messageId: 'm6',
      note: 'A parabola can open downwards too'
    })
    expect(screen.queryByRole('textbox', { name: 'What was wrong' })).toBeNull()
    await act(async () => {
      fireEvent.click(marked)
    })
    expect(invoke).toHaveBeenCalledWith('slips:unflag', { messageId: 'm6' })
    expect(
      screen.getByRole('button', { name: 'Mark this reply as wrong' }).getAttribute('aria-pressed')
    ).toBe('false')
  })

  it('shows replies marked earlier as marked', async () => {
    const invoke = (window as unknown as { lc: { invoke: Invoke } }).lc.invoke
    const base = invoke.getMockImplementation()!
    invoke.mockImplementation(async (channel: string, p: unknown) =>
      channel === 'slips:flagged' ? ['m6'] : base(channel, p)
    )
    render(<LessonView sessionId="s1" />)
    await waitFor(() =>
      expect(
        screen
          .getByRole('button', { name: 'Mark this reply as wrong' })
          .getAttribute('aria-pressed')
      ).toBe('true')
    )
  })
})

describe('study time switched off (Settings › General)', () => {
  const noTime: FirstRunValue = {
    deadlines: true,
    papers: true,
    boundaries: false,
    resume: true,
    corner: true,
    time: false,
    setTab: async () => undefined,
    startTour: () => undefined
  }
  const paused = (): SessionView =>
    view({
      session: session({ phase: 'planning', plan: null, currentNodeId: null }),
      messages: base.slice(0, 3),
      checks: [check(2, undefined, true)]
    })
  const plans = (): number =>
    (window.lc.invoke as Mock).mock.calls.filter(([c]) => c === 'turn:plan').length

  it('with study time on, a lesson after the probe waits on the sitting screen', async () => {
    current = paused()
    render(<LessonView sessionId="s1" />)
    expect(await screen.findByText('Time for this sitting')).toBeTruthy()
    expect(plans()).toBe(0)
  })

  it('with study time off, a lesson waiting after the probe goes straight on to its plan', async () => {
    current = paused()
    render(
      <FirstRunContext.Provider value={noTime}>
        <LessonView sessionId="s1" />
      </FirstRunContext.Provider>
    )
    expect(await screen.findByRole('button', { name: 'Make the plan' })).toBeTruthy()
    expect(screen.queryByText('Time for this sitting')).toBeNull()
    expect(plans()).toBe(1)
  })
})
