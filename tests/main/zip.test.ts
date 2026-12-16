import { describe, expect, it } from 'vitest'
import { readZip } from '../../src/main/library/zip'
import { makeZip } from '../fixtures/make-zip'

describe('readZip', () => {
  const zip = makeZip([
    { name: 'ppt/slides/slide1.xml', text: '<a:t>one</a:t>' },
    { name: 'ppt/media/image1.png', text: 'not wanted', store: true },
    { name: 'ppt/presentation.xml', text: '<p:presentation/>', store: true }
  ])

  it('reads the wanted entries, stored or deflated', () => {
    const out = readZip(zip, (n) => n.endsWith('.xml'))
    expect([...out.keys()]).toEqual(['ppt/slides/slide1.xml', 'ppt/presentation.xml'])
    expect(out.get('ppt/slides/slide1.xml')?.toString('utf8')).toBe('<a:t>one</a:t>')
    expect(out.get('ppt/presentation.xml')?.toString('utf8')).toBe('<p:presentation/>')
  })

  it('refuses something that is not a zip', () => {
    expect(() => readZip(Buffer.from('plain text, not a zip'), () => true)).toThrow(/zip/)
  })

  it('refuses an entry that would unpack too big', () => {
    const big = makeZip([{ name: 'a.xml', text: 'x'.repeat(5000) }])
    expect(() => readZip(big, () => true, 1000)).toThrow()
  })
})
