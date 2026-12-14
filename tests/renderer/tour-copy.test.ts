import { describe, expect, it } from 'vitest'
import { en, ru } from '../../src/shared/locales'

/** Every leaf of a nested dictionary as "a.b.c". */
function keys(obj: object, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k
    return v && typeof v === 'object' ? keys(v as object, key) : [key]
  })
}

const tourKeys = (dict: typeof en): string[] =>
  keys((dict.app as { tour?: object }).tour ?? {}, 'app.tour').sort()

const TOUR_SETTINGS = ['tour_title', 'tour_note', 'tour_button'] as const

describe("the tour's copy", () => {
  it('has every app.tour key in both English and Russian', () => {
    expect(tourKeys(en).length).toBeGreaterThan(0)
    expect(tourKeys(ru)).toEqual(tourKeys(en))
  })

  it('names the stops, the buttons and the dialog in both languages', () => {
    for (const k of [
      'app.tour.count',
      'app.tour.skip',
      'app.tour.back',
      'app.tour.next',
      'app.tour.done',
      'app.tour.example_label',
      'app.tour.label',
      'app.tour.end.title',
      'app.tour.end.body'
    ]) {
      expect(tourKeys(en), k).toContain(k)
      expect(tourKeys(ru), k).toContain(k)
    }
    for (const stop of ['start', 'lesson', 'checks', 'graph', 'fading'])
      for (const part of ['kicker', 'title', 'body'])
        expect(tourKeys(en)).toContain(`app.tour.${stop}.${part}`)
  })

  it('has the Settings tour row in both languages', () => {
    for (const dict of [en, ru]) {
      const general = (dict.settings as { general?: Record<string, string> }).general ?? {}
      for (const k of TOUR_SETTINGS)
        expect(general[k]?.trim(), `settings.general.${k}`).toBeTruthy()
    }
  })

  it('keeps the counter placeholders in Russian', () => {
    const ruTour = (ru.app as unknown as { tour: { count: string } }).tour
    expect(ruTour.count).toBe('{{n}} из {{total}}')
  })

  it('has no em dashes in any of the tour copy', () => {
    for (const dict of [en, ru]) {
      const tour = (dict.app as { tour?: object }).tour ?? {}
      const general = (dict.settings as { general?: object }).general ?? {}
      expect(JSON.stringify(tour)).not.toContain('\u2014')
      expect(JSON.stringify(general)).not.toContain('\u2014')
    }
  })

  it('gives the Russian example answers in full', () => {
    const options = (
      ru.app as unknown as {
        tour: { example: { lesson: { check: { options: Record<string, string> } } } }
      }
    ).tour.example.lesson.check.options
    expect(options.same).toBe('Одинаково')
  })
})
