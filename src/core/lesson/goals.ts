/**
 * Lesson goals the app writes for him (practice from ideas, a review, practising lost marks).
 * A goal becomes the lesson's title and his first message, so it is written in the language of
 * the moment it is made and kept as it is.
 */
import { tEn, type TFunction } from '../../shared/i18n'

/** Practice started from ideas alone. */
export function practiceIdeasGoal(count: number, t: TFunction = tEn): string {
  return count === 1
    ? t('main.app.goals.practice_one_idea')
    : t('main.app.goals.practice_ideas', { count })
}

/** A review of fading ideas. */
export function reviewGoal(count: number, t: TFunction = tEn): string {
  return count === 1
    ? t('main.app.goals.review_one_idea')
    : t('main.app.goals.review_ideas', { count })
}

/** Practice on the topics where a marked paper lost marks. */
export function lostMarksGoal(
  subject: string,
  topics: string[],
  title: string,
  t: TFunction = tEn
): string {
  return t('main.app.goals.lost_marks', { subject, topics: topics.join(', '), title })
}
