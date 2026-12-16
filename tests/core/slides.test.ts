import { describe, expect, it } from 'vitest'
import { slideOrder, slideText } from '../../src/core/library/slides'

const slide = (title: string, ...lines: string[]): string =>
  [
    '<?xml version="1.0"?><p:sld xmlns:a="a" xmlns:p="p"><p:cSld><p:spTree>',
    `<p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>${title}</a:t></a:r></a:p></p:txBody></p:sp>`,
    '<p:sp><p:txBody>',
    ...lines.map((l) => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`),
    '</p:txBody></p:sp></p:spTree></p:cSld></p:sld>'
  ].join('')

describe('slideText', () => {
  it('reads the title first, then each paragraph on its own line', () => {
    const xml = slide('Made-up waves', 'Speed is frequency times wavelength', 'A second point')
    expect(slideText(xml)).toBe(
      'Made-up waves\nSpeed is frequency times wavelength\nA second point'
    )
  })

  it('joins runs in one paragraph and decodes entities', () => {
    const xml =
      '<p:sld><p:sp><p:txBody><a:p><a:r><a:t>F &amp; m</a:t></a:r><a:r><a:t> &lt; 3 &#8364;</a:t></a:r></a:p></p:txBody></p:sp></p:sld>'
    expect(slideText(xml)).toBe('F & m < 3 €')
  })

  it('a slide with no text is empty', () => {
    expect(slideText('<p:sld><p:spTree/></p:sld>')).toBe('')
  })
})

describe('slideOrder', () => {
  const presentation =
    '<p:presentation><p:sldIdLst><p:sldId id="257" r:id="rId9"/><p:sldId id="256" r:id="rId2"/></p:sldIdLst></p:presentation>'
  const rels =
    '<Relationships><Relationship Id="rId2" Type="x/slide" Target="slides/slide1.xml"/><Relationship Id="rId9" Type="x/slide" Target="slides/slide2.xml"/></Relationships>'

  it('follows the order the deck lists, not the file numbers', () => {
    expect(
      slideOrder(presentation, rels, ['ppt/slides/slide1.xml', 'ppt/slides/slide2.xml'])
    ).toEqual(['ppt/slides/slide2.xml', 'ppt/slides/slide1.xml'])
  })

  it('falls back on the file numbers when the list is missing', () => {
    expect(
      slideOrder(null, null, [
        'ppt/slides/slide10.xml',
        'ppt/slides/slide2.xml',
        'ppt/slides/slide1.xml'
      ])
    ).toEqual(['ppt/slides/slide1.xml', 'ppt/slides/slide2.xml', 'ppt/slides/slide10.xml'])
  })
})
