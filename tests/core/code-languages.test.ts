import { describe, expect, it } from 'vitest'
import {
  LANGUAGES,
  codeAnswerLines,
  guessLanguage,
  isLanguage,
  isRunnable,
  languageOf,
  languageOfFence,
  lessonLanguage
} from '../../src/core/code/languages'
import { validateToolCall, type ToolContext } from '../../src/core/engine/validate-tools'
import { setPlanShape } from '../../src/core/engine/tool-schemas'

describe('the language registry', () => {
  it('gives every language a label, a fence, a kit and goal words', () => {
    for (const l of LANGUAGES) {
      expect(l.label).toBeTruthy()
      expect(l.fence).toBeTruthy()
      expect(l.goalWords.length).toBeGreaterThan(0)
      expect(l.kit === null).toBe(!l.runnable)
    }
    expect(languageOf('cpp').label).toBe('C++')
    expect(languageOf('csharp').label).toBe('C#')
    expect(languageOf('nonsense').id).toBe('python')
  })

  it('runs every language but Git, each with its own tools', () => {
    expect(LANGUAGES.filter((l) => !isRunnable(l.id)).map((l) => l.id)).toEqual(['git'])
    expect(Object.fromEntries(LANGUAGES.map((l) => [l.id, l.kit]))).toEqual({
      python: 'python',
      sql: 'python',
      git: null,
      c: 'xcode',
      cpp: 'xcode',
      csharp: 'dotnet',
      java: 'java',
      javascript: 'node',
      typescript: 'node',
      rust: 'rust'
    })
  })

  it('no two languages share a fence name', () => {
    const names = LANGUAGES.flatMap((l) => [l.id, l.fence, ...l.aliases])
    const owners = new Map<string, string>()
    for (const l of LANGUAGES)
      for (const n of new Set([l.id, l.fence, ...l.aliases])) {
        expect(owners.get(n) ?? l.id).toBe(l.id)
        owners.set(n, l.id)
      }
    expect(names).toContain('c++')
  })

  it('reads a Markdown fence, its usual short names included', () => {
    expect(languageOfFence('cpp')?.id).toBe('cpp')
    expect(languageOfFence('C++')?.id).toBe('cpp')
    expect(languageOfFence('js')?.id).toBe('javascript')
    expect(languageOfFence('ts')?.id).toBe('typescript')
    expect(languageOfFence('cs')?.id).toBe('csharp')
    expect(languageOfFence('rs')?.id).toBe('rust')
    expect(languageOfFence('bash')?.id).toBe('git')
    expect(languageOfFence('c')?.id).toBe('c')
    expect(languageOfFence('java')?.id).toBe('java')
    expect(languageOfFence('mermaid')).toBeNull()
    expect(languageOfFence(undefined)).toBeNull()
  })

  it('tells the tutor when a language could not run for lack of tools', () => {
    const lines = codeAnswerLines({
      code: 'fn main() {}',
      language: 'rust',
      run: { output: 'The Rust tools are not installed.', ok: false, missing: true }
    })
    expect(lines.join('\n')).toMatch(/could not run: the Rust tools are not installed/)
    expect(lines.join('\n')).not.toMatch(/stopped with an error/)
  })
})

describe('the goal-words guess', () => {
  const cases: Array<[string, string | null]> = [
    ['Learn Rust ownership and borrowing', 'rust'],
    ['Pointers in C++', 'cpp'],
    ['cpp templates', 'cpp'],
    ['LINQ in C#', 'csharp'],
    ['Async in .NET', 'csharp'],
    ['Java generics', 'java'],
    ['JavaScript closures', 'javascript'],
    ['How does Node.js handle events?', 'javascript'],
    ['TypeScript generics', 'typescript'],
    ['Python decorators', 'python'],
    ['Pointers and arrays in C', 'c'],
    ['C programming: malloc and free', 'c'],
    ['Указатели в языке Си', 'c'],
    ['Изучить Rust', 'rust'],
    ['Основы C++', 'cpp'],
    ['SQL joins', 'sql'],
    ['Git branches and merges', 'git'],
    ['Query a SQLite table from Python', 'sql'],
    ['Why does iron rust faster in salt water?', null],
    ['Rust on iron: a redox reaction', null],
    ['Vitamin C and the immune system', null],
    ['Paper 2 part C revision', null],
    ['Grade C to grade A in maths', null],
    ['The French Revolution', null]
  ]
  for (const [goal, want] of cases)
    it(`${JSON.stringify(goal)} → ${want ?? 'none'}`, () => expect(guessLanguage(goal)).toBe(want))

  it("the plan's language wins over the goal's words", () => {
    expect(lessonLanguage({ codeLanguage: 'java', goal: 'Python decorators' })).toBe('java')
    expect(lessonLanguage({ codeLanguage: null, goal: 'Python decorators' })).toBe('python')
    expect(lessonLanguage({ codeLanguage: 'cobol', goal: 'Rust traits' })).toBe('rust')
    expect(lessonLanguage({ goal: 'The French Revolution' })).toBeNull()
  })
})

describe("set_plan's code language", () => {
  const planning: ToolContext = {
    phase: 'planning',
    pendingCheckId: null,
    hasProbe: true,
    planIds: []
  }
  const plan = (extra: Record<string, unknown>): ReturnType<typeof validateToolCall> =>
    validateToolCall(
      'set_plan',
      { nodes: [{ id: 'a', title: 'Ownership', dependsOn: [] }], ...extra },
      planning
    )

  it('is optional, and named in the tool wording', () => {
    expect(plan({}).ok).toBe(true)
    expect(setPlanShape.codeLanguage.description).toContain('csharp')
  })

  it('takes a known language and refuses an unknown one', () => {
    expect(plan({ codeLanguage: 'rust' })).toMatchObject({
      ok: true,
      value: { args: { codeLanguage: 'rust' } }
    })
    const bad = plan({ codeLanguage: 'kotlin' })
    expect(bad.ok).toBe(false)
    expect(isLanguage('kotlin')).toBe(false)
  })
})
