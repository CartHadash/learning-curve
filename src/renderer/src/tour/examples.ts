/**
 * The tour's example content (first-time experience design 2026-12-05, "The stages"): a short
 * lesson on why ice floats and a small graph, shipped with the app in both languages. It is only
 * ever drawn on a stage, never stored, so every id here is local to the stages.
 */
import type { TFunction } from '../../../shared/i18n'
import type { Check, PlanNode } from '../../../core/types'
import type { GraphMapData, MapIdea } from '../../../shared/ipc'
import { localDate } from '../../../core/common/dates'
import { addDays } from '../../../core/review/schedule'
import { AREA_PALETTE } from '../../../core/graph/areas'

export type StepState = PlanNode['status']

const STEPS = [
  { key: 'density', status: 'done' },
  { key: 'bonds', status: 'done' },
  { key: 'freezing', status: 'current' },
  { key: 'floating', status: 'todo' }
] as const

/** The lesson stage's content: four steps, on the third, with a graded multiple-choice check. */
export function exampleLesson(t: TFunction): {
  title: string
  steps: StepState[]
  /** The same steps as the top bar's plan, with their titles. */
  plan: PlanNode[]
  text: string
  check: Check
} {
  const plan: PlanNode[] = STEPS.map((s, i) => ({
    id: `example-${s.key}`,
    title: t(`app.tour.example.lesson.steps.${s.key}`),
    dependsOn: i ? [`example-${STEPS[i - 1].key}`] : [],
    status: s.status
  }))
  return {
    title: t('app.tour.example.lesson.title'),
    steps: plan.map((p) => p.status),
    plan,
    text: t('app.tour.example.lesson.text'),
    check: {
      id: 'example-check',
      sessionId: 'example',
      messageSeq: 1,
      kind: 'choice',
      nodeId: 'example-freezing',
      prompt: t('app.tour.example.lesson.check.prompt'),
      options: [
        t('app.tour.example.lesson.check.options.ice'),
        t('app.tour.example.lesson.check.options.water'),
        t('app.tour.example.lesson.check.options.same')
      ],
      correctIndex: 0,
      explanation: t('app.tour.example.lesson.check.explanation'),
      createdAt: ''
    }
  }
}

type AreaKey = 'water' | 'floating' | 'heat'

/** Each area's colour from the graph's own palette, so the example reads like a real graph. */
const AREAS: Array<{ key: AreaKey; colour: string }> = [
  { key: 'water', colour: AREA_PALETTE[1] },
  { key: 'floating', colour: AREA_PALETTE[2] },
  { key: 'heat', colour: AREA_PALETTE[3] }
]

type IdeaKey =
  | 'density'
  | 'polar'
  | 'hydrogen_bonds'
  | 'ice'
  | 'weight'
  | 'buoyancy'
  | 'floats'
  | 'pressure'
  | 'temperature'
  | 'latent'
  | 'capacity'
  | 'flow'

/**
 * The ideas: id, dictionary key, area, how many days ago it was last learned or reviewed, and in
 * how many days its review falls. Reviews more than a few days off draw strong; the one fading
 * idea is past its review day.
 */
const IDEAS: Array<{ id: number; key: IdeaKey; area: AreaKey; ago: number; due: number }> = [
  { id: 1, key: 'density', area: 'water', ago: 1, due: 9 },
  { id: 2, key: 'polar', area: 'water', ago: 1, due: 2 },
  { id: 3, key: 'hydrogen_bonds', area: 'water', ago: 0, due: 6 },
  { id: 4, key: 'ice', area: 'water', ago: 0, due: 4 },
  { id: 5, key: 'weight', area: 'floating', ago: 5, due: 12 },
  { id: 6, key: 'buoyancy', area: 'floating', ago: 19, due: -6 },
  { id: 7, key: 'floats', area: 'floating', ago: 4, due: 8 },
  { id: 8, key: 'pressure', area: 'floating', ago: 6, due: 3 },
  { id: 9, key: 'temperature', area: 'heat', ago: 9, due: 14 },
  { id: 10, key: 'latent', area: 'heat', ago: 10, due: 5 },
  { id: 11, key: 'capacity', area: 'heat', ago: 11, due: 2 },
  { id: 12, key: 'flow', area: 'heat', ago: 9, due: 10 }
]

/** The one idea that has faded: buoyancy, last reviewed weeks ago. */
export const FADING_ID = 6

/** Each link runs from a premise to the idea it leads to. */
const LINKS: Array<[number, number]> = [
  [2, 3],
  [3, 4],
  [1, 4],
  [1, 7],
  [6, 7],
  [9, 10]
]

/**
 * The graph stage's content: twelve ideas in three areas with six links, one of them fading.
 * `dim` draws the fading idea pale (the stage sets it on the fading stop).
 */
export function exampleGraph(t: TFunction, opts: { dim?: boolean } = {}): GraphMapData {
  const today = localDate()
  const ideas: MapIdea[] = IDEAS.map((i) => ({
    id: i.id,
    name: t(`app.tour.example.graph.ideas.${i.key}.name`),
    text: t(`app.tour.example.graph.ideas.${i.key}.text`),
    group: `example:${i.area}`,
    sources: [],
    areaId: i.area,
    active: addDays(today, -i.ago),
    due: addDays(today, i.due),
    ...(i.id === FADING_ID ? { fading: true, dim: !!opts.dim } : {})
  }))
  const areas = AREAS.map((a) => ({
    id: a.key,
    name: t(`app.tour.example.graph.areas.${a.key}`),
    colour: a.colour,
    count: IDEAS.filter((i) => i.area === a.key).length
  }))
  return {
    ideas,
    links: LINKS.map(([source, target]) => ({ source, target })),
    groups: areas.map((a) => ({ key: `example:${a.id}`, label: a.name, count: a.count })),
    total: ideas.length,
    areas
  }
}
