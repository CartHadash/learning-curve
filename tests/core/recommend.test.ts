import { describe, expect, it } from 'vitest'
import { MAX_SUGGESTIONS, recommend, type RecommendInput } from '../../src/core/today/recommend'
import { makeI18n } from '../../src/shared/i18n'

const base = (over: Partial<RecommendInput> = {}): RecommendInput => ({
  today: '2026-11-19',
  deadlines: [],
  gaps: [],
  weak: [],
  tracks: [],
  ...over
})

describe('recommend', () => {
  it('orders deadlines, gaps, weak topics and tracks, and suggests at most three', () => {
    const r = recommend(
      base({
        deadlines: [
          {
            uid: 'd1',
            title: 'Business IA draft',
            due: '2026-11-20',
            subjectName: 'Business management HL'
          },
          { uid: 'd2', title: 'Far away essay', due: '2026-11-30', subjectName: null }
        ],
        gaps: [
          {
            subjectId: 'math-aa-hl',
            subjectName: 'Mathematics: analysis and approaches HL',
            topicId: 'g_line',
            topicName: 'Lines in 3D',
            percent: 58
          }
        ],
        weak: [
          {
            subjectId: 'math-aa-hl',
            topicId: 'c_der',
            topicName: 'Derivative rules',
            percent: 42,
            trend: 'down',
            flagged: false
          },
          {
            subjectId: 'math-aa-hl',
            topicId: 'g_line',
            topicName: 'Lines in 3D',
            percent: 58,
            trend: null,
            flagged: true
          },
          {
            subjectId: 'physics-sl',
            topicId: 'ph_a1',
            topicName: 'Kinematics',
            percent: null,
            trend: null,
            flagged: true
          }
        ],
        tracks: [{ sessionId: 's1', title: 'Guitar scales', trackName: 'Guitar' }]
      })
    )
    expect(r.plan.map((x) => x.kind)).toEqual(['deadline', 'gap', 'weak'])
    expect(r.plan.every((x) => !('minutes' in x))).toBe(true)
    expect(r.plan[0]).toMatchObject({
      title: 'Business IA draft',
      action: {
        type: 'lesson',
        goal: 'Help me with "Business IA draft" for Business management HL'
      }
    })
    expect(r.plan[0].why).toMatch(/due tomorrow/)
    expect(r.plan[1].action).toEqual({
      type: 'paper',
      subjectId: 'math-aa-hl',
      subjectName: 'Mathematics: analysis and approaches HL',
      topic: 'Lines in 3D'
    })
    expect(r.plan[2].why).toMatch(/42% and falling/)
    // Lines in 3D appears once (as the gap); the far deadline isn't due within 7 days.
    expect(r.plan).toHaveLength(MAX_SUGGESTIONS)
    expect('later' in r).toBe(false)
  })

  it('an empty plan when there is nothing', () => {
    expect(recommend(base())).toEqual({ plan: [] })
    const struggled = recommend(
      base({
        gaps: [{ subjectId: 's', subjectName: 'S', topicId: 't', topicName: 'T', percent: null }]
      })
    )
    expect(struggled.plan[0].why).toMatch(/struggled with it on a recent school paper/)
  })

  it('a deadline just after midnight is due on its local day', () => {
    const zone = process.env.TZ
    process.env.TZ = 'Europe/Madrid'
    // 00:30 on 2 December in Madrid is 23:30 on 1 December in UTC.
    const r = recommend(
      base({
        today: '2026-12-01',
        deadlines: [
          { uid: 'e', title: 'Essay', due: '2026-12-01T23:30:00.000Z', subjectName: null }
        ]
      })
    )
    expect(r.plan[0].why).toBe('due tomorrow')
    process.env.TZ = zone
  })
})

describe('recommend in Russian', () => {
  const ru = makeI18n('ru').t

  it('writes every reason and goal he reads in Russian', () => {
    const r = recommend(
      base({
        deadlines: [
          { uid: 'a', title: 'IA', due: '2026-11-19', subjectName: 'Physics SL' },
          { uid: 'b', title: 'Essay', due: '2026-11-20', subjectName: null },
          { uid: 'c', title: 'Lab', due: '2026-11-24', subjectName: null }
        ]
      }),
      ru
    )
    expect(r.plan.map((p) => p.why)).toEqual([
      'сдать сегодня · Physics SL',
      'сдать завтра',
      'сдать через 5 дней'
    ])
    expect(r.plan[0].action).toEqual({ type: 'lesson', goal: 'Помогите мне с «IA» по Physics SL' })
  })

  it('a gap, a weak topic and a track', () => {
    const r = recommend(
      base({
        gaps: [{ subjectId: 's', subjectName: 'S', topicId: 'g', topicName: 'G', percent: 58 }],
        weak: [
          {
            subjectId: 's',
            topicId: 'w',
            topicName: 'Производные',
            percent: 42,
            trend: 'down',
            flagged: true
          }
        ],
        tracks: [{ sessionId: 's1', title: 'Гаммы', trackName: 'Guitar' }]
      }),
      ru
    )
    expect(r.plan[0].why).toBe('Разрыв на экзамене: тему Вы понимаете, но в работах набираете 58%')
    expect(r.plan[1].why).toBe('Слабая тема: 42% и снижается, отмечена как слабая в Ваших заметках')
    expect(r.plan[1].action).toEqual({ type: 'practice', goal: 'Потренироваться: Производные' })
    expect(r.plan[2].why).toBe('Продолжайте: Guitar')
  })
})
