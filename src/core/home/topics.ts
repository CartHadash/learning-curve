/**
 * The topics the start screen's questions come from (start screen design 2026-12-04, goal 2): a
 * general set, so the app suits anyone; a topic that matches one of his subjects takes that
 * subject's colour.
 */
export const TOPICS = [
  'maths',
  'computing',
  'technology',
  'physics',
  'chemistry',
  'biology',
  'history',
  'languages',
  'economics',
  'geography',
  'art',
  'music',
  'philosophy'
] as const
export type Topic = (typeof TOPICS)[number]

/** How a subject's name shows it is one of these topics (English and Russian names). */
const MATCH: Record<Topic, RegExp> = {
  maths: /^(math|матем|алгебр|геометр)/i,
  physics: /^(physics|физик)/i,
  chemistry: /^(chem|хими)/i,
  biology: /^(bio|биолог)/i,
  history: /^(history|истори)/i,
  languages:
    /english|spanish|russian|french|german|chinese|language|английск|испанск|русск|французск|немецк|язык/i,
  computing: /^(cs\b|computer|информат)/i,
  technology: /^(design tech|technolog|технолог)/i,
  economics: /econ|business|эконом|бизнес/i,
  geography: /^(geograph|географ)/i,
  art: /^(visual art|art\b|изо|искусств)/i,
  music: /^(music|музык)/i,
  philosophy: /^(philosoph|tok\b|theory of knowledge|философ)/i
}

export function topicColour(
  topic: Topic,
  subjects: Array<{ name: string; colour: string }>
): string | null {
  return subjects.find((s) => s.colour && MATCH[topic].test(s.name.trim()))?.colour ?? null
}

/**
 * How often each topic's questions come up, against 1: maths, computing and how today's technology
 * works lean ahead (his feedback 2026-12-05), and no topic drops out.
 */
export const TOPIC_WEIGHT: Record<Topic, number> = {
  maths: 3,
  computing: 3,
  technology: 3,
  physics: 2,
  economics: 2,
  chemistry: 1.5,
  biology: 1.5,
  history: 1,
  languages: 1,
  geography: 1,
  art: 1,
  music: 1,
  philosophy: 1
}

/**
 * The items in a random order where heavier ones tend to come first: each gets the key
 * u^(1/weight) for a uniform u, and the largest keys lead (Efraimidis and Spirakis). Taking the
 * first n is a weighted draw of n without repeats.
 */
export function weightedOrder<T>(items: T[], weight: (item: T) => number, rand: () => number): T[] {
  return items
    .map((item) => ({ item, key: rand() ** (1 / weight(item)) }))
    .sort((a, b) => b.key - a.key)
    .map((x) => x.item)
}
