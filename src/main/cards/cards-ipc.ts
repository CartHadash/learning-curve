/** IPC for flashcards: the cards to show, and a grade on one (feedback round design §7.2). */
import { ipcMain } from 'electron'
import type { Channel, Req, Res } from '../../shared/ipc'
import type { CardsRepo } from '../db/cards-repo'
import type { ReviewsRepo } from '../db/reviews-repo'
import type { FeatureName } from '../../core/usage/events'
import { GRADES, GRADE_VERDICT, pickCards, type Grade } from '../../core/flashcards/cards'

function handle<C extends Channel>(channel: C, fn: (p: Req<C>) => Res<C> | Promise<Res<C>>): void {
  ipcMain.handle(channel, (_e, p: Req<C>) => fn(p))
}

const MAX_IDS = 200

export function registerCardHandlers(d: {
  cards: CardsRepo
  reviews: ReviewsRepo
  today: () => string
  count?: (feature: FeatureName) => void
}): void {
  handle('cards:list', (p) => {
    const ids = Array.isArray(p?.ids)
      ? p.ids.filter((x): x is number => Number.isInteger(x)).slice(0, MAX_IDS)
      : null
    const order = ids ?? d.reviews.fading(d.today())
    const cards = pickCards(d.cards.ideas(order), order)
    if (cards.length > 0) d.count?.('flashcards-started')
    return cards
  })
  handle('cards:grade', (p) => {
    const id: unknown = p?.id
    const grade: unknown = p?.grade
    if (typeof id !== 'number' || !Number.isInteger(id)) throw new Error('Not an idea id.')
    if (typeof grade !== 'string' || !GRADES.includes(grade as Grade))
      throw new Error('Not a grade.')
    if (!d.cards.ideas([id]).has(id)) return null
    d.reviews.record([id], GRADE_VERDICT[grade as Grade], d.today())
    return { due: d.reviews.states().get(id)!.due }
  })
}
