import { describe, expect, it } from 'vitest'
import {
  validateToolCall,
  CHECK_WAITING_ERROR,
  type ToolContext
} from '../../src/core/engine/validate-tools'
import { WORDS_MISSING } from '../../src/core/engine/tool-schemas'

const probing: ToolContext = {
  phase: 'probing',
  pendingCheckId: null,
  hasProbe: false,
  planIds: []
}
const teaching: ToolContext = {
  phase: 'teaching',
  pendingCheckId: null,
  hasProbe: true,
  planIds: ['n1', 'n2']
}

describe('the words he reads with a check or question (token fix round 2)', () => {
  const check = { kind: 'math', prompt: 'Find $x$.', expectedLatex: '4' }
  it('refuses a check or question without words, saying what to put there', () => {
    for (const words of [undefined, '', '   ']) {
      expect(validateToolCall('ask_check', { ...check, words }, probing)).toEqual({
        ok: false,
        error: WORDS_MISSING
      })
      expect(validateToolCall('ask_question', { words, question: 'Why?' }, probing)).toEqual({
        ok: false,
        error: WORDS_MISSING
      })
    }
  })

  it('trims the words and puts back the backslashes JSON swallowed', () => {
    const r = validateToolCall('ask_check', { ...check, words: ' As $h \to 0$, ' }, probing)
    expect(r.ok && r.value.name === 'ask_check' && r.value.args.words).toBe('As $h \\to 0$,')
    const q = validateToolCall('ask_question', { words: '$\theta$?', question: 'Q' }, probing)
    expect(q.ok && q.value.name === 'ask_question' && q.value.args.words).toBe('$\\theta$?')
  })
})

describe('ask_check', () => {
  it('accepts a valid choice check', () => {
    const r = validateToolCall(
      'ask_check',
      {
        words: 'Here is the next one.',
        kind: 'choice',
        prompt: 'Which?',
        options: ['A', 'B', 'C'],
        correctIndex: 1,
        explanation: 'Because.'
      },
      probing
    )
    expect(r.ok).toBe(true)
  })

  it('refuses a choice check with too few, duplicate or out-of-range options', () => {
    expect(
      validateToolCall(
        'ask_check',
        {
          words: 'Here is the next one.',
          kind: 'choice',
          prompt: 'Q',
          options: ['A'],
          correctIndex: 0
        },
        probing
      ).ok
    ).toBe(false)
    expect(
      validateToolCall(
        'ask_check',
        {
          words: 'Here is the next one.',
          kind: 'choice',
          prompt: 'Q',
          options: ['A', ' a '],
          correctIndex: 0
        },
        probing
      ).ok
    ).toBe(false)
    expect(
      validateToolCall(
        'ask_check',
        {
          words: 'Here is the next one.',
          kind: 'choice',
          prompt: 'Q',
          options: ['A', 'B'],
          correctIndex: 2
        },
        probing
      ).ok
    ).toBe(false)
    expect(
      validateToolCall(
        'ask_check',
        { words: 'Here is the next one.', kind: 'choice', prompt: 'Q', options: ['A', 'B'] },
        probing
      ).ok
    ).toBe(false)
  })

  it('accepts a math check with or without an expected answer, but refuses unbalanced LaTeX', () => {
    expect(
      validateToolCall(
        'ask_check',
        {
          words: 'Here is the next one.',
          kind: 'math',
          prompt: 'Differentiate',
          expectedLatex: '2x'
        },
        teaching
      ).ok
    ).toBe(true)
    expect(
      validateToolCall(
        'ask_check',
        { words: 'Here is the next one.', kind: 'math', prompt: 'Prove it' },
        teaching
      ).ok
    ).toBe(true)
    expect(
      validateToolCall(
        'ask_check',
        { words: 'Here is the next one.', kind: 'math', prompt: 'Q', expectedLatex: '\\frac{1}{2' },
        teaching
      ).ok
    ).toBe(false)
    expect(
      validateToolCall(
        'ask_check',
        {
          words: 'Here is the next one.',
          kind: 'math',
          prompt: 'Q',
          expectedLatex: '2',
          sigFigs: 0
        },
        teaching
      ).ok
    ).toBe(false)
  })

  it('refuses explain checks while probing, allows them while teaching', () => {
    expect(
      validateToolCall(
        'ask_check',
        { words: 'Here is the next one.', kind: 'explain', prompt: 'Why?' },
        probing
      ).ok
    ).toBe(false)
    expect(
      validateToolCall(
        'ask_check',
        { words: 'Here is the next one.', kind: 'explain', prompt: 'Why?' },
        teaching
      ).ok
    ).toBe(true)
  })

  it('refuses a second check while one is waiting, with the exact message', () => {
    const r = validateToolCall(
      'ask_check',
      { words: 'Here is the next one.', kind: 'explain', prompt: 'Why?' },
      { ...teaching, pendingCheckId: 'c1' }
    )
    expect(r).toEqual({ ok: false, error: CHECK_WAITING_ERROR })
    expect(CHECK_WAITING_ERROR).toBe('A check is already waiting for the learner; end your turn.')
  })
})

describe('ask_question', () => {
  it('accepts a question with optional options, refuses while a check waits', () => {
    expect(
      validateToolCall(
        'ask_question',
        { words: 'Here is the next one.', question: 'Which level?', options: ['SL', 'HL'] },
        probing
      ).ok
    ).toBe(true)
    expect(
      validateToolCall(
        'ask_question',
        { words: 'Here is the next one.', question: 'Which level?' },
        { ...probing, pendingCheckId: 'c' }
      ).ok
    ).toBe(false)
  })
})

describe('probe_done', () => {
  const strands = [
    {
      name: 'Vectors',
      floor: 'dot product',
      ceiling: 'planes',
      misconceptions: [],
      buildFrom: 'dot product'
    }
  ]
  it('is accepted only while probing, with at least one strand', () => {
    expect(validateToolCall('probe_done', { goal: 'g', strands }, probing).ok).toBe(true)
    expect(validateToolCall('probe_done', { goal: 'g', strands: [] }, probing).ok).toBe(false)
    expect(validateToolCall('probe_done', { goal: 'g', strands }, teaching).ok).toBe(false)
  })
})

describe('set_plan', () => {
  const planning: ToolContext = {
    phase: 'planning',
    pendingCheckId: null,
    hasProbe: true,
    planIds: []
  }
  it('needs a finished probe', () => {
    expect(
      validateToolCall('set_plan', { nodes: [{ id: 'a', title: 'A', dependsOn: [] }] }, probing).ok
    ).toBe(false)
  })
  it('set_plan accepts known topic ids and refuses unknown ones', () => {
    const nodes = [{ id: 'a', title: 'A', dependsOn: [] }]
    const ctx = { ...planning, topicIds: new Set(['g_plane', 'g_line']) }
    expect(validateToolCall('set_plan', { nodes, topics: ['g_plane'] }, ctx).ok).toBe(true)
    const bad = validateToolCall('set_plan', { nodes, topics: ['g_plane', 'nope'] }, ctx)
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.error).toContain('Unknown topic id(s): nope')
    expect(validateToolCall('set_plan', { nodes }, ctx).ok).toBe(true)
  })
  it('accepts a valid dependency map', () => {
    const nodes = [
      { id: 'a', title: 'A', dependsOn: [] },
      { id: 'b', title: 'B', dependsOn: ['a'] }
    ]
    expect(validateToolCall('set_plan', { nodes }, planning).ok).toBe(true)
  })
  it('refuses duplicate ids, unknown dependencies and cycles', () => {
    expect(
      validateToolCall(
        'set_plan',
        {
          nodes: [
            { id: 'a', title: 'A', dependsOn: [] },
            { id: 'a', title: 'B', dependsOn: [] }
          ]
        },
        planning
      ).ok
    ).toBe(false)
    expect(
      validateToolCall('set_plan', { nodes: [{ id: 'a', title: 'A', dependsOn: ['z'] }] }, planning)
        .ok
    ).toBe(false)
    const cycle = [
      { id: 'a', title: 'A', dependsOn: ['b'] },
      { id: 'b', title: 'B', dependsOn: ['a'] }
    ]
    expect(validateToolCall('set_plan', { nodes: cycle }, planning).ok).toBe(false)
  })
})

describe('set_current_node and lesson_done', () => {
  it('set_current_node needs an id from the plan', () => {
    expect(validateToolCall('set_current_node', { id: 'n2' }, teaching).ok).toBe(true)
    expect(validateToolCall('set_current_node', { id: 'n9' }, teaching).ok).toBe(false)
  })
  const recap = { summary: 'You can now find the distance from a point to a plane.' }
  it('lesson_done is only accepted while teaching', () => {
    expect(validateToolCall('lesson_done', recap, teaching).ok).toBe(true)
    expect(validateToolCall('lesson_done', recap, probing).ok).toBe(false)
  })
  // A real lesson (2026-12-15): the tutor posed a new check, then ended the lesson in the same
  // turn with the recap "x", so he never got to answer and the closing card showed "x".
  it('lesson_done is refused while a check posed this turn waits for him', () => {
    const r = validateToolCall('lesson_done', recap, { ...teaching, pendingCheckId: 'c1' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(/check is waiting/i)
  })
  it('lesson_done needs a real recap, not a stray placeholder', () => {
    for (const summary of ['x', '  x  ', '...', 'Done.', 'ok ok'])
      expect(validateToolCall('lesson_done', { summary }, teaching).ok, summary).toBe(false)
    expect(
      validateToolCall('lesson_done', { summary: 'Fourier sums now make sense.' }, teaching).ok
    ).toBe(true)
  })
  it('lesson_done is refused while plan steps are still to do', () => {
    const r = validateToolCall('lesson_done', recap, { ...teaching, openSteps: ['n2'] })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('n2')
  })
})

it('refuses unknown tools', () => {
  expect(validateToolCall('delete_everything', {}, teaching).ok).toBe(false)
})

describe('set_current_node while the plan waits', () => {
  it('is refused in planning, so teaching cannot start before his reply', () => {
    const ctx: ToolContext = {
      phase: 'planning',
      pendingCheckId: null,
      hasProbe: true,
      planIds: ['n1']
    }
    const r = validateToolCall('set_current_node', { id: 'n1' }, ctx)
    expect(r.ok).toBe(false)
    expect(r.ok ? '' : r.error).toMatch(/reply/i)
  })
})

describe('ask_check: purpose and plan node', () => {
  const choice = { kind: 'choice', prompt: 'p', options: ['a', 'b'], correctIndex: 0 }
  it('accepts a prediction tied to a plan node while teaching', () => {
    expect(
      validateToolCall(
        'ask_check',
        { words: 'Here is the next one.', ...choice, purpose: 'predict', nodeId: 'n1' },
        teaching
      ).ok
    ).toBe(true)
  })
  it('refuses a prediction while probing', () => {
    expect(
      validateToolCall(
        'ask_check',
        { words: 'Here is the next one.', ...choice, purpose: 'predict' },
        probing
      ).ok
    ).toBe(false)
  })
  it('refuses a node that is not in the plan', () => {
    const r = validateToolCall(
      'ask_check',
      { words: 'Here is the next one.', ...choice, nodeId: 'zz' },
      teaching
    )
    expect(r.ok).toBe(false)
  })
})

describe('make_demo', () => {
  const demo = {
    title: 'Gradient descent playground',
    brief: 'A slider for the learning rate',
    skill: 'how-things-work',
    facts: ['A rate of 0.1 converges', 'A rate of 1.1 diverges']
  }
  it('is allowed while teaching, once per turn', () => {
    expect(validateToolCall('make_demo', demo, teaching).ok).toBe(true)
    expect(validateToolCall('make_demo', demo, { ...teaching, demosThisTurn: 1 }).ok).toBe(false)
  })
  it('is refused while probing or after a check has been posed', () => {
    expect(validateToolCall('make_demo', demo, probing).ok).toBe(false)
    expect(validateToolCall('make_demo', demo, { ...teaching, pendingCheckId: 'c' }).ok).toBe(false)
  })
  it('needs one to five results that must come out right', () => {
    const noFacts = { title: demo.title, brief: demo.brief }
    expect(validateToolCall('make_demo', noFacts, teaching).ok).toBe(false)
    expect(validateToolCall('make_demo', { ...demo, facts: [] }, teaching).ok).toBe(false)
    const six = Array.from({ length: 6 }, (_, i) => `fact ${i}`)
    expect(validateToolCall('make_demo', { ...demo, facts: six }, teaching).ok).toBe(false)
    expect(validateToolCall('make_demo', { ...demo, facts: six.slice(1) }, teaching).ok).toBe(true)
  })
  it('never fails over a skill that is missing or unknown', () => {
    const noSkill = { title: demo.title, brief: demo.brief, facts: demo.facts }
    expect(validateToolCall('make_demo', noSkill, teaching).ok).toBe(true)
    expect(validateToolCall('make_demo', { ...demo, skill: 'cobol' }, teaching).ok).toBe(true)
  })
})

describe('visuals in the plan', () => {
  const visual = { title: 'Slicing', brief: 'drag over cells', facts: ['a[1:3] has 2 rows'] }
  const node = (i: number, v?: object): object => ({
    id: `n${i}`,
    title: `Step ${i}`,
    dependsOn: [],
    ...(v ? { visual: v } : {})
  })
  const planning: ToolContext = {
    phase: 'planning',
    pendingCheckId: null,
    hasProbe: true,
    planIds: []
  }
  const plan = (n: number, withVisual: number): object => ({
    nodes: Array.from({ length: n }, (_, i) => node(i + 1, i < withVisual ? visual : undefined))
  })
  it('a step may have one, none is fine, and six is the most', () => {
    expect(validateToolCall('set_plan', plan(8, 0), planning).ok).toBe(true)
    expect(validateToolCall('set_plan', plan(8, 6), planning).ok).toBe(true)
    const seven = validateToolCall('set_plan', plan(8, 7), planning)
    expect(seven.ok ? '' : seven.error).toMatch(/at most 6/)
  })
  it('counts the ones kept steps already have', () => {
    const visuals = [{ nodeId: 'n8', shown: false }]
    expect(validateToolCall('set_plan', plan(8, 6), { ...planning, visuals }).ok).toBe(false)
    // A step that is leaving the plan takes its visual with it.
    expect(validateToolCall('set_plan', plan(7, 6), { ...planning, visuals }).ok).toBe(true)
  })
  it('needs facts to test against, like any visual', () => {
    const nodes = [node(1, { title: 'T', brief: 'b' })]
    expect(validateToolCall('set_plan', { nodes }, planning).ok).toBe(false)
  })
})

describe('show_visual', () => {
  const ctx: ToolContext = {
    ...teaching,
    planIds: ['n1', 'n2', 'n3'],
    visuals: [
      { nodeId: 'n1', shown: true },
      { nodeId: 'n2', shown: false }
    ]
  }
  const error = (id: string, over: Partial<ToolContext> = {}): string => {
    const r = validateToolCall('show_visual', { id }, { ...ctx, ...over })
    return r.ok ? '' : r.error
  }
  it('shows a step its visual while teaching, as the one visual of the turn', () => {
    expect(error('n2')).toBe('')
    expect(error('n2', { demosThisTurn: 1 })).toMatch(/one visual/i)
    expect(error('n2', { phase: 'planning' })).not.toBe('')
    expect(error('n2', { pendingCheckId: 'c' })).toBe(CHECK_WAITING_ERROR)
  })
  it('says why when there is nothing to show', () => {
    expect(error('n1')).toMatch(/already/)
    expect(error('n3')).toMatch(/no visual/i)
    expect(error('zz')).toMatch(/no visual/i)
  })
})

describe('library tools', () => {
  it('can be used while probing or teaching, but not after a check is posed', () => {
    expect(validateToolCall('search_library', { query: 'dot product' }, probing).ok).toBe(true)
    expect(validateToolCall('read_pages', { file: 3, pages: '12-14' }, teaching).ok).toBe(true)
    expect(
      validateToolCall('search_library', { query: 'x' }, { ...teaching, pendingCheckId: 'c' }).ok
    ).toBe(false)
  })
  it('find_sections takes topic codes and title words, and nothing too long', () => {
    expect(validateToolCall('find_sections', { topics: ['T1'], query: 'waves' }, teaching).ok).toBe(
      true
    )
    expect(validateToolCall('find_sections', {}, probing).ok).toBe(true)
    expect(validateToolCall('find_sections', { query: 'x'.repeat(101) }, teaching).ok).toBe(false)
    expect(validateToolCall('find_sections', {}, { ...teaching, pendingCheckId: 'c' }).ok).toBe(
      false
    )
  })
})

describe('practice tools', () => {
  const open = {
    id: 'p1',
    sessionId: 's',
    seq: 1,
    messageSeq: 2,
    mode: 'recall' as const,
    kind: 'choice' as const,
    prompt: 'Q',
    options: ['a', 'b'],
    correctIndex: 0,
    modelSolution: 'Because a.',
    targetIds: [1],
    hints: [],
    createdAt: ''
  }
  const ctx = (practice: ToolContext['practice']): ToolContext => ({
    phase: 'teaching',
    pendingCheckId: null,
    hasProbe: false,
    planIds: [],
    practice
  })
  const base = { owed: [], heEnded: false, hintAsked: false, stage: 'mixed' as const, done: false }
  const idle = ctx({ ...base, open: null })
  const pose = {
    mode: 'recall',
    kind: 'choice',
    prompt: 'Which vector is normal to $2x-y+3z=5$?',
    options: ['$(2,-1,3)$', '$(5,0,0)$'],
    correctIndex: 0,
    modelSolution: 'Read the coefficients of x, y and z: (2, -1, 3).',
    targetIds: [1]
  }

  it('pose_problem is refused while a problem is open', () => {
    expect(validateToolCall('pose_problem', pose, idle).ok).toBe(true)
    const r = validateToolCall('pose_problem', pose, ctx({ ...base, open }))
    expect(r.ok).toBe(false)
  })

  it('pose_problem needs valid options for choice and checkable latex for math', () => {
    expect(validateToolCall('pose_problem', { ...pose, options: ['only one'] }, idle).ok).toBe(
      false
    )
    expect(validateToolCall('pose_problem', { ...pose, correctIndex: 5 }, idle).ok).toBe(false)
    expect(
      validateToolCall(
        'pose_problem',
        {
          ...pose,
          kind: 'math',
          options: undefined,
          correctIndex: undefined,
          expectedLatex: '\\frac{1'
        },
        idle
      ).ok
    ).toBe(false)
    expect(validateToolCall('pose_problem', { ...pose, modelSolution: 'b' }, idle).ok).toBe(false)
  })

  it('a retest must name a problem that is owed', () => {
    expect(validateToolCall('pose_problem', { ...pose, retestOf: 9 }, idle).ok).toBe(false)
    expect(
      validateToolCall(
        'pose_problem',
        { ...pose, retestOf: 3 },
        ctx({ ...base, open: null, owed: [{ id: 'p1', seq: 3 }] })
      ).ok
    ).toBe(true)
  })

  it('give_hint needs an open, unanswered problem', () => {
    const hint = { level: 1, text: 'Look at the coefficients.' }
    expect(validateToolCall('give_hint', hint, idle).ok).toBe(false)
    expect(validateToolCall('give_hint', hint, ctx({ ...base, open, hintAsked: true })).ok).toBe(
      true
    )
    const answered = { ...open, answer: { choiceIndex: 1 } }
    expect(
      validateToolCall('give_hint', hint, ctx({ ...base, open: answered, hintAsked: true })).ok
    ).toBe(false)
  })

  it('problem_verdict needs an answered problem and says where it broke or what worked', () => {
    const answered = ctx({ ...base, open: { ...open, answer: { choiceIndex: 1 } } })
    expect(
      validateToolCall(
        'problem_verdict',
        { verdict: 'wrong', firstBreak: 'x' },
        ctx({ ...base, open })
      ).ok
    ).toBe(false)
    expect(validateToolCall('problem_verdict', { verdict: 'wrong' }, answered).ok).toBe(false)
    expect(validateToolCall('problem_verdict', { verdict: 'right' }, answered).ok).toBe(false)
    expect(
      validateToolCall('problem_verdict', { verdict: 'right', whatWorked: 'Read n off.' }, answered)
        .ok
    ).toBe(true)
    expect(
      validateToolCall(
        'problem_verdict',
        { verdict: 'partial', firstBreak: 'Sign slip.' },
        answered
      ).ok
    ).toBe(true)
  })

  it('practice_done is refused while retests are owed, unless he ended it', () => {
    expect(
      validateToolCall(
        'practice_done',
        { summary: 'Good.' },
        ctx({ ...base, open: null, stage: 'finish', owed: [{ id: 'p1', seq: 3 }] })
      ).ok
    ).toBe(false)
    expect(
      validateToolCall(
        'practice_done',
        { summary: 'Good.' },
        ctx({ ...base, open: null, owed: [{ id: 'p1', seq: 3 }], heEnded: true })
      ).ok
    ).toBe(true)
    expect(validateToolCall('practice_done', { summary: 'Good.' }, ctx({ ...base, open })).ok).toBe(
      false
    )
  })

  it('give_hint is only for a hint he asked for, one per turn', () => {
    const hint = { level: 3, text: 'n is (a,b,c).' }
    expect(validateToolCall('give_hint', hint, ctx({ ...base, open })).ok).toBe(false)
    expect(
      validateToolCall('give_hint', hint, ctx({ ...base, open, hintAsked: true, hintsThisTurn: 1 }))
        .ok
    ).toBe(false)
  })

  it('practice_done waits for the finish stage, and nothing runs once the session is done', () => {
    const early = ctx({ ...base, open: null, stage: 'mixed' })
    expect(validateToolCall('practice_done', { summary: 'Good.' }, early).ok).toBe(false)
    expect(
      validateToolCall(
        'practice_done',
        { summary: 'Good.' },
        ctx({ ...base, open: null, stage: 'finish' })
      ).ok
    ).toBe(true)
    const done = ctx({ ...base, open: null, stage: 'finish', done: true })
    expect(validateToolCall('practice_done', { summary: 'Again.' }, done).ok).toBe(false)
    expect(validateToolCall('pose_problem', pose, done).ok).toBe(false)
  })

  it('the refusal names owed retests by problem number', () => {
    const r = validateToolCall(
      'practice_done',
      { summary: 'Good.' },
      ctx({ ...base, open: null, stage: 'retest', owed: [{ id: 'abc-uuid', seq: 3 }] })
    )
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error).toContain('problem 3')
      expect(r.error).not.toContain('abc-uuid')
    }
  })

  it('lesson tools are refused in practice and practice tools in lessons', () => {
    expect(
      validateToolCall(
        'ask_check',
        { words: 'Here is the next one.', kind: 'explain', prompt: 'Why?' },
        idle
      ).ok
    ).toBe(false)
    expect(validateToolCall('pose_problem', pose, teaching).ok).toBe(false)
  })
})

describe('set_current_node names the valid ids when it refuses (review: Critical 1)', () => {
  it('lists the plan ids', () => {
    const r = validateToolCall(
      'set_current_node',
      { id: 'groupby' },
      { phase: 'teaching', pendingCheckId: null, hasProbe: true, planIds: ['n1', 'n2'] }
    )
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toMatch(/n1, n2/)
  })
})
