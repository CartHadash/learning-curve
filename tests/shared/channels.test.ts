import { describe, expect, it } from 'vitest'
import { CHANNELS } from '../../src/shared/ipc'

describe('preload channel list', () => {
  it('lets the subjects, boundaries, tracker and tag channels through', () => {
    for (const c of [
      'subjects:list',
      'subjects:rename-topic',
      'subjects:add-topic',
      'subjects:remove-topic',
      'boundaries:get',
      'boundaries:set',
      'marks:subject',
      'tags:get',
      'tags:set',
      'tags:confirm',
      'tracks:add'
    ])
      expect(CHANNELS).toContain(c)
  })
})
