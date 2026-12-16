import { describe, expect, it } from 'vitest'
import { validateToolCall, type ToolContext } from '../../src/core/engine/validate-tools'
import { formatAnswerTurn } from '../../src/core/engine/turn-input'
import {
  LANGUAGES,
  asksForCode,
  isLanguage,
  isRunnable,
  languageNames
} from '../../src/core/code/languages'
import { askCheckShape } from '../../src/core/engine/tool-schemas'
import type { Check } from '../../src/core/types'

const teaching: ToolContext = {
  phase: 'teaching',
  pendingCheckId: null,
  hasProbe: true,
  planIds: ['n1']
}
const ask = (args: Record<string, unknown>): ReturnType<typeof validateToolCall> =>
  validateToolCall(
    'ask_check',
    { words: 'Here is the next one.', prompt: 'Write it.', ...args },
    teaching
  )

describe('languages', () => {
  it('knows Python, SQL, Git and the compiled and scripted languages', () => {
    expect(LANGUAGES.map((l) => l.id)).toEqual([
      'python',
      'sql',
      'git',
      'c',
      'cpp',
      'csharp',
      'java',
      'javascript',
      'typescript',
      'rust'
    ])
    expect(isLanguage('git')).toBe(true)
    expect(isLanguage('python')).toBe(true)
    expect(isLanguage('cobol')).toBe(false)
  })

  it('names every language in the tutor-facing wording', () => {
    expect(languageNames()).toBe(
      'python, sql, git, c, cpp, csharp, java, javascript, typescript or rust'
    )
    expect(askCheckShape.code.unwrap().shape.language.description).toBe(
      'python, sql, git, c, cpp, csharp, java, javascript, typescript or rust.'
    )
    expect(ask({ kind: 'code' })).toMatchObject({
      ok: false,
      error: expect.stringContaining(
        'python, sql, git, c, cpp, csharp, java, javascript, typescript or rust'
      )
    })
  })
})

describe('asksForCode', () => {
  it('spots a question that asks him to write, paste or fix code', () => {
    expect(asksForCode('Paste your two lines of code here (survival rate per Pclass).')).toBe(true)
    expect(asksForCode('Write a function `mean(xs)` and say why it divides by len.')).toBe(true)
    expect(asksForCode('Fix the bug in this query, then explain it.')).toBe(true)
    expect(asksForCode('Type the pandas line that adds the column.')).toBe(true)
  })

  it('leaves questions that only talk about code alone', () => {
    expect(asksForCode('Explain why transform keeps one row per passenger.')).toBe(false)
    expect(
      asksForCode('For this filter, write out (a) the True/False mask and (b) the rows kept.')
    ).toBe(false)
    expect(asksForCode('What does this code print, and why?')).toBe(false)
  })
})

describe('ask_check kind code', () => {
  it('accepts a Python check with starter code, and SQL with a practice database', () => {
    expect(
      ask({ kind: 'code', code: { language: 'python', starter: 'def f(x):\n    pass' } }).ok
    ).toBe(true)
    expect(
      ask({
        kind: 'code',
        code: { language: 'sql', setup: 'CREATE TABLE t (a INT); INSERT INTO t VALUES (1);' }
      }).ok
    ).toBe(true)
  })

  it('needs a known language, keeps setup to SQL, and keeps code to code checks', () => {
    expect(ask({ kind: 'code' })).toMatchObject({ ok: false })
    expect(ask({ kind: 'code', code: { language: 'cobol' } })).toMatchObject({ ok: false })
    expect(
      ask({ kind: 'code', code: { language: 'python', setup: 'CREATE TABLE t (a)' } })
    ).toMatchObject({
      ok: false
    })
    expect(ask({ kind: 'explain', code: { language: 'python' } })).toMatchObject({ ok: false })
  })
})

describe('formatAnswerTurn for code', () => {
  const check: Check = {
    id: 'c',
    sessionId: 's',
    messageSeq: 2,
    kind: 'code',
    prompt: 'Sum the list.',
    code: { language: 'python' },
    createdAt: ''
  }

  it('shows his code in a fenced block and what it printed when he ran it', () => {
    const t = formatAnswerTurn(
      check,
      { code: 'print(sum([1, 2]))', language: 'python', run: { output: '3\n', ok: true } },
      null
    )
    expect(t).toContain('His code (Python):\n```python\nprint(sum([1, 2]))\n```')
    expect(t).toContain('Output when he ran it:\n```\n3\n```')
  })

  it("says so when he didn't run it, or when the run failed", () => {
    expect(formatAnswerTurn(check, { code: 'x', language: 'python', run: null }, null)).toContain(
      "He didn't run it before submitting."
    )
    expect(
      formatAnswerTurn(
        check,
        { code: 'x', language: 'python', run: { output: 'NameError: x', ok: false } },
        null
      )
    ).toContain('It stopped with an error when he ran it:')
  })
})

describe('code checks with tests', () => {
  it('ask_check takes up to ten named Python tests, and only for Python', () => {
    const tests = [{ name: 'means per city', code: 'assert means["Rome"] == 15' }]
    expect(ask({ kind: 'code', code: { language: 'python', tests } }).ok).toBe(true)
    expect(
      ask({ kind: 'code', code: { language: 'sql', setup: 'CREATE TABLE t(a)', tests } }).ok
    ).toBe(false)
    const many = Array.from({ length: 11 }, (_, i) => ({ name: `t${i}`, code: 'assert True' }))
    expect(ask({ kind: 'code', code: { language: 'python', tests: many } }).ok).toBe(false)
  })

  it('the teacher sees which tests passed and why the others failed', () => {
    const check = {
      id: 'c',
      sessionId: 's',
      messageSeq: 1,
      kind: 'code',
      prompt: 'P',
      createdAt: ''
    } as Check
    const t = formatAnswerTurn(
      check,
      {
        code: 'means = {}',
        language: 'python',
        run: {
          output: '',
          ok: false,
          tests: [
            { name: 'means per city', ok: false, message: "KeyError: 'Rome'" },
            { name: 'is a dict', ok: true }
          ]
        }
      },
      null
    )
    expect(t).toMatch(/Tests: 1 of 2 passed/)
    expect(t).toMatch(/✗ means per city: KeyError: 'Rome'/)
    expect(t).toMatch(/✓ is a dict/)
  })
})

describe('Git answers', () => {
  it('Git is never run; every other language is', () => {
    expect(isRunnable('python')).toBe(true)
    expect(isRunnable('rust')).toBe(true)
    expect(isRunnable('sql')).toBe(true)
    expect(isRunnable('git')).toBe(false)
    expect(isRunnable('cobol')).toBe(false)
  })

  it('ask_check takes a Git code check', () => {
    expect(ask({ kind: 'code', code: { language: 'git', starter: 'git ' } }).ok).toBe(true)
  })

  it('the teacher reads his Git commands as terminal commands that were not run', () => {
    const check = {
      id: 'c',
      sessionId: 's',
      messageSeq: 1,
      kind: 'code',
      prompt: 'Commit only notes.txt.',
      code: { language: 'git' },
      createdAt: ''
    } as Check
    const t = formatAnswerTurn(
      check,
      { code: 'git add notes.txt\ngit commit -m "notes"', language: 'git', run: null },
      null
    )
    expect(t).toContain('His commands (Git):\n```sh\ngit add notes.txt\ngit commit -m "notes"\n```')
    expect(t).toMatch(/not run/)
    expect(t).not.toContain("He didn't run it before submitting.")
  })
})
