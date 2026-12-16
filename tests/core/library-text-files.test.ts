import { describe, expect, it } from 'vitest'
import {
  isSourceFile,
  isTextFile,
  isLibraryFile,
  textPages,
  LINES_PER_PAGE
} from '../../src/core/library/text-files'

const nb = (cells: unknown[]): string =>
  JSON.stringify({ cells, metadata: {}, nbformat: 4, nbformat_minor: 5 })

describe('which files count', () => {
  it('lessons take PDFs, slides, photos, code and text; the library reads PDFs, Python and notebooks', () => {
    for (const p of ['a.pdf', 'b.PY', 'c.ipynb', 'd.sql', 'e.csv', 'f.md', 'g.txt', 'h.java'])
      expect(isSourceFile(p)).toBe(true)
    for (const p of ['i.pptx', 'j.PNG', 'k.jpeg', 'l.heic']) expect(isSourceFile(p)).toBe(true)
    for (const p of ['a.exe', 'b.docx', 'c.gif', 'd.key', 'noext'])
      expect(isSourceFile(p)).toBe(false)
    expect(isTextFile('x.py')).toBe(true)
    expect(isTextFile('x.pdf')).toBe(false)
    // Decks and photos are read by their own readers, not as text.
    expect(isTextFile('x.pptx')).toBe(false)
    expect(isTextFile('x.jpg')).toBe(false)
    expect(isLibraryFile('x.ipynb')).toBe(true)
    expect(isLibraryFile('x.csv')).toBe(false)
  })
})

describe('textPages: plain files', () => {
  it('splits a file into pages of numbered lines', () => {
    const src = Array.from({ length: 200 }, (_, i) => `print(${i + 1})`).join('\n')
    const { pages } = textPages('loop.py', src)
    expect(pages.map((p) => p.page)).toEqual([1, 2, 3])
    expect(pages[0].text.split('\n')).toHaveLength(LINES_PER_PAGE)
    expect(pages[0].text.split('\n')[0]).toBe('  1 | print(1)')
    expect(pages[1].text.split('\n')[0]).toBe(' 81 | print(81)')
    expect(pages[2].text.split('\n').at(-1)).toBe('200 | print(200)')
  })

  it('a short file is one page; an empty one still has a page', () => {
    expect(textPages('a.txt', 'hello\n').pages).toEqual([{ page: 1, text: '1 | hello' }])
    expect(textPages('a.txt', '').pages).toHaveLength(1)
  })

  it('maps the classes and functions of a Python file to their pages', () => {
    const lines = ['import math', 'class Stack:', '    def push(self, x):', '        pass']
    for (let i = 0; i < 100; i++) lines.push('# filler')
    lines.push('def area(r):', '    return math.pi * r ** 2')
    const { outline } = textPages('shapes.py', lines.join('\n'))
    expect(outline).toEqual([
      { title: 'class Stack', page: 1, depth: 0 },
      { title: 'def push', page: 1, depth: 1 },
      { title: 'def area', page: 2, depth: 0 }
    ])
  })

  it('refuses a binary file with a text name', () => {
    expect(() => textPages('data.txt', 'abc\u0000def')).toThrow(/isn.t a text file/)
  })
})

describe('textPages: notebooks', () => {
  it('shows Markdown, code with its run number, and printed output', () => {
    const { pages, outline } = textPages(
      'week3.ipynb',
      nb([
        { cell_type: 'markdown', source: ['# Lists\n', 'Some notes'] },
        {
          cell_type: 'code',
          execution_count: 4,
          source: 'xs = [1, 2]\nprint(len(xs))',
          outputs: [{ output_type: 'stream', name: 'stdout', text: ['2\n'] }]
        },
        {
          cell_type: 'code',
          execution_count: 5,
          source: 'xs',
          outputs: [{ output_type: 'execute_result', data: { 'text/plain': '[1, 2]' } }]
        }
      ])
    )
    expect(pages).toHaveLength(1)
    const t = pages[0].text
    expect(t).toContain('# Lists\nSome notes')
    expect(t).toContain('In [4]:\nxs = [1, 2]\nprint(len(xs))\nOut:\n2')
    expect(t).toContain('In [5]:\nxs\nOut:\n[1, 2]')
    expect(outline).toEqual([{ title: 'Lists', page: 1, depth: 0 }])
  })

  it('shows an error plainly, without terminal colour codes', () => {
    const t = textPages(
      'bug.ipynb',
      nb([
        {
          cell_type: 'code',
          execution_count: 1,
          source: '1/0',
          outputs: [
            {
              output_type: 'error',
              ename: 'ZeroDivisionError',
              evalue: 'division by zero',
              traceback: ['\u001b[0;31mZeroDivisionError\u001b[0m: division by zero']
            }
          ]
        }
      ])
    ).pages[0].text
    expect(t).toContain('ZeroDivisionError: division by zero')
    expect(t).not.toContain('\u001b')
  })

  it('a long traceback keeps its end, where the actual error is', () => {
    const frames = Array.from({ length: 60 }, (_, i) => `frame ${i}`)
    const t = textPages(
      'pandas.ipynb',
      nb([
        {
          cell_type: 'code',
          execution_count: 3,
          source: "df['col']",
          outputs: [{ output_type: 'error', ename: 'KeyError', evalue: "'col'", traceback: frames }]
        }
      ])
    ).pages[0].text
    expect(t).toContain("KeyError: 'col'")
    expect(t).toContain('frame 59')
    expect(t).not.toContain('frame 0\n')
    expect(t).toMatch(/… \(\d+ earlier lines\)/)
  })

  it('cuts long output and leaves pictures out', () => {
    const many = Array.from({ length: 500 }, (_, i) => `${i}\n`)
    const t = textPages(
      'big.ipynb',
      nb([
        {
          cell_type: 'code',
          execution_count: 2,
          source: 'plot()',
          outputs: [
            { output_type: 'stream', name: 'stdout', text: many },
            { output_type: 'display_data', data: { 'image/png': 'iVBORw0KGgo'.repeat(1000) } }
          ]
        }
      ])
    )
      .pages.map((p) => p.text)
      .join('\n')
    expect(t).toContain('… (480 more lines)')
    expect(t).toContain('[picture]')
    expect(t).not.toContain('iVBORw0KGgo')
  })

  it('groups cells into pages without splitting a short cell', () => {
    const cell = (n: number): unknown => ({
      cell_type: 'code',
      execution_count: n,
      source: Array.from({ length: 30 }, () => 'x = 1').join('\n'),
      outputs: []
    })
    const { pages } = textPages('long.ipynb', nb([cell(1), cell(2), cell(3), cell(4)]))
    expect(pages.length).toBeGreaterThan(1)
    for (const p of pages) expect(p.text.match(/In \[/g)!.length).toBeGreaterThan(0)
    expect(
      pages
        .map((p) => p.text)
        .join('\n')
        .match(/In \[/g)
    ).toHaveLength(4)
  })

  it('refuses a notebook that is not valid JSON', () => {
    expect(() => textPages('broken.ipynb', '{"cells": [')).toThrow(/notebook/)
  })
})

describe('textPages: the small fixes', () => {
  it('a comment at the start of a line inside a class keeps the class open', () => {
    const src = [
      'class Queue:',
      '# the front is index 0',
      '    def put(self, x):',
      '        pass'
    ].join('\n')
    expect(textPages('q.py', src).outline).toEqual([
      { title: 'class Queue', page: 1, depth: 0 },
      { title: 'def put', page: 1, depth: 1 }
    ])
  })

  it('a heading far down a long Markdown cell gets the page it lands on', () => {
    const lines = Array.from({ length: 100 }, (_, i) => `line ${i}`)
    lines.push('## Later')
    const { outline } = textPages(
      'long.ipynb',
      nb([{ cell_type: 'markdown', source: lines.join('\n') }])
    )
    expect(outline).toEqual([{ title: 'Later', page: 2, depth: 1 }])
  })

  it('a table that is only HTML becomes rows of text', () => {
    const html =
      '<table><thead><tr><th></th><th>city</th></tr></thead><tbody><tr><th>0</th><td>Rome &amp; co</td></tr></tbody></table>'
    const t = textPages(
      'df.ipynb',
      nb([
        {
          cell_type: 'code',
          execution_count: 1,
          source: 'df',
          outputs: [{ output_type: 'execute_result', data: { 'text/html': html } }]
        }
      ])
    ).pages[0].text
    expect(t).toContain('| city')
    expect(t).toContain('0 | Rome & co')
    expect(t).not.toContain('<td>')
  })

  it('reads an old notebook (nbformat 3, with worksheets)', () => {
    const old = JSON.stringify({
      nbformat: 3,
      worksheets: [
        {
          cells: [
            {
              cell_type: 'code',
              prompt_number: 1,
              input: 'print(1)',
              outputs: [{ output_type: 'stream', text: '1\n' }]
            }
          ]
        }
      ]
    })
    const t = textPages('old.ipynb', old).pages[0].text
    expect(t).toContain('In [1]:\nprint(1)\nOut:\n1')
  })
})
