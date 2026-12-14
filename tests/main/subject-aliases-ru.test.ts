/** Subjects written in Russian are still recognised (Russian version design 2026-12-03). */
import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrations'
import { SubjectsRepo } from '../../src/main/db/subjects-repo'
import { CATALOG } from '../../src/core/subjects/catalog'

let repo: SubjectsRepo

beforeEach(() => {
  const db = openDatabase(':memory:')
  migrate(db)
  repo = new SubjectsRepo(db)
  repo.seed(CATALOG)
})

describe('Russian subject names', () => {
  it.each([
    ['математика: пределы', 'math-aa-hl'],
    ['Контрольная по математике', 'math-aa-hl'],
    ['физика — волны', 'physics-sl'],
    ['задача по физике', 'physics-sl'],
    ['бизнес: маркетинг', 'business-hl'],
    ['эссе по английскому', 'english-a-hl'],
    ['английский язык и литература', 'english-a-hl'],
    ['информатика: рекурсия', 'cs-sl'],
    ['проект по информатике', 'cs-sl'],
    ['испанский: subjuntivo', 'spanish-b-sl'],
    ['урок испанского', 'spanish-b-sl']
  ])('"%s" is %s', (text, id) => {
    expect(repo.matchSubject(text)).toBe(id)
  })

  it('covers every subject in the catalogue', () => {
    for (const s of CATALOG)
      expect(
        s.aliases.some((a) => /\p{Script=Cyrillic}/u.test(a)),
        s.id
      ).toBe(true)
  })
})
