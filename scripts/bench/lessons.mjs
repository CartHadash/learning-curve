/* eslint-disable @typescript-eslint/explicit-function-return-type */
/**
 * The usage bench: teaches scripted lessons in a hidden development copy of the app, on a throwaway
 * profile, and prints what each one cost from the app's own usage log. It uses real Claude usage,
 * so ask first. Run `npx electron-vite build`, then `node scripts/bench/lessons.mjs` (every run) or
 * `node scripts/bench/lessons.mjs 0,1` (some of RUNS). Results: docs/bench/2026-12-22-effort.md.
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
const REPO = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, ''),
  B = mkdtempSync(join(tmpdir(), 'lc-bench-'))
const LESSON = [
  'I want to understand derivatives as a rate of change. I know the gradient of a straight line from school, but not what it means for a curve. A diagram would help me see it.',
  "For a straight line the gradient is rise over run, and it is the same everywhere. For a curve I think it changes from point to point, but I don't know how to measure it at one point.",
  'Average speed is the distance travelled divided by the time taken, so between two moments it is the change in position over the change in time.',
  'If the gap h gets smaller, the line through the two points gets closer to just touching the curve at one point, so its slope becomes the slope of the tangent there.',
  'For f(x) = x^2: (f(x + h) - f(x)) / h = (2xh + h^2) / h = 2x + h, and as h goes to 0 that becomes 2x. So at x = 3 the gradient is 6.',
  'So the derivative tells me how fast f is changing at one instant, like the speed on a speedometer rather than the average speed over a trip. Can we stop here for today?'
]
const PY = [
  'I want to build a tiny Python program that reads sales from a file and prints the total. I know variables, print and simple for loops, but I have never read a file. Keep it to two or three small pieces.',
  "Yes, that project fits. int() turns text like '12' into a number, and a for loop goes through a list one item at a time.",
  'split() gives a list of strings, so I have to turn each one into a number before I add it. I have never used open() though.',
  'That is what I want, the card fits. Please go ahead with the plan.',
  {
    code: "def total(rows):\n    s = 0\n    for r in rows:\n        s += int(r)\n    return s\n\nrows = open('data.csv').read().split()\nprint(total(rows))\n",
    text: "open('data.csv').read() gives all the text, split() cuts it into strings, and int() turns each into a number before I add it to the total."
  },
  'The loop starts from 0 and adds each number, so an empty file prints 0. Can we stop here for today?'
]
const HIST = [
  'I want to make a one-page timeline of the causes of the First World War that a younger student could follow. I know the assassination in Sarajevo and that there were alliances, but not how they fit together. Keep it to three or four small pieces.',
  'Yes, that project fits. The alliances were Germany and Austria-Hungary with Italy on one side, and France, Russia and Britain on the other.',
  'I think the assassination was the trigger, and the alliances and the arms race were why it spread, but I am not sure why Russia joined.',
  'That is what I want, the card fits. Please go ahead with the plan.',
  'First piece: 1879 Germany and Austria-Hungary agree to defend each other. 1894 France and Russia do the same. 1904 and 1907 Britain settles its quarrels with France and Russia. This matters because a quarrel between two countries could now pull in the rest.',
  '28 June 1914 the assassination, 28 July Austria-Hungary declares war on Serbia, 30 July Russia mobilises to back Serbia, 1 August Germany declares war on Russia. Can we stop here for today?'
]
const RUNS = [
  ['lesson', LESSON, 'high'],
  ['lesson', LESSON, 'medium'],
  ['lesson', LESSON, 'high'],
  ['lesson', LESSON, 'medium'],
  ['python project', PY, 'high'],
  ['python project', PY, 'medium'],
  ['history project', HIST, 'high'],
  ['history project', HIST, 'medium']
]
const only = process.argv[2]
  ? process.argv[2]
      .split(',')
      .map(Number)
      .filter((i) => RUNS[i])
  : RUNS.map((_, i) => i)
const data = mkdtempSync(B + '/data-'),
  PORT = 9400 + Math.floor(Math.random() * 400)
const env = { ...process.env }
for (const k of Object.keys(env)) if (/^(CLAUDE|ANTHROPIC|ELECTRON_RUN)/.test(k)) delete env[k]
const child = spawn(
  REPO + '/node_modules/.bin/electron',
  ['.', '--background', `--user-data-dir=${data}`, `--remote-debugging-port=${PORT}`],
  { cwd: REPO, env, stdio: ['ignore', 'pipe', 'pipe'] }
)
let log = ''
child.stdout.on('data', (d) => (log += d))
child.stderr.on('data', (d) => (log += d))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let ws,
  n = 0
const wait = new Map()
for (let i = 0; i < 60 && !ws; i++) {
  await sleep(500)
  try {
    const p = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(
      (t) => t.type === 'page'
    )
    if (p) {
      ws = new WebSocket(p.webSocketDebuggerUrl)
      await new Promise((r) => (ws.onopen = r))
    }
  } catch {
    // not up yet: try again
  }
}
if (!ws) {
  console.log('NO WINDOW', log.slice(-1500))
  child.kill()
  process.exit(1)
}
ws.onmessage = (e) => {
  const m = JSON.parse(e.data)
  wait.get(m.id)?.(m)
  wait.delete(m.id)
}
const inv = (ch, p) =>
  new Promise((ok, no) => {
    const id = ++n
    wait.set(id, (m) => {
      const r = m.result
      if (r?.exceptionDetails)
        no(new Error(ch + ': ' + (r.exceptionDetails.exception?.description || '').slice(0, 300)))
      else ok(r?.result?.value)
    })
    ws.send(
      JSON.stringify({
        id,
        method: 'Runtime.evaluate',
        params: {
          awaitPromise: true,
          returnByValue: true,
          expression: `window.lc.invoke(${JSON.stringify(ch)},${JSON.stringify(p) ?? 'undefined'})`
        }
      })
    )
  })
await sleep(1500)
const dbf = (log.match(/\[db\] ready at (.+)/) || [])[1]
await inv('setup:skip').catch((e) => console.log('skip', e.message))
const idle = async (id) => {
  for (let i = 0; i < 600; i++) {
    const v = await inv('sessions:get', { id })
    if (v.turn.status !== 'running') return v
    await sleep(500)
  }
  throw new Error('timeout')
}
async function one(k) {
  const [name, script, effort] = RUNS[k]
  const project = name !== 'lesson'
  const steps = []
  try {
    const s = await inv('sessions:create', {
      goal: script[0],
      model: 'sonnet',
      effort,
      ownStart: true,
      ...(project ? { project: true } : {})
    })
    const t0 = Date.now()
    let go = false
    const act = async (label, f) => {
      const t = Date.now()
      const p = f()
      await sleep(400)
      await p
      const v = await idle(s.id)
      steps.push([label, Math.round((Date.now() - t) / 1000), v.turn.status, v.session.phase])
      if (v.turn.status === 'error') throw new Error(v.turn.error)
      return v
    }
    let v = await act('goal', () => inv('turn:start', { sessionId: s.id }))
    const plan = async () => {
      if (!go && v.session.phase !== 'probing' && !v.session.plan) {
        go = true
        await inv('study:set-sitting', { minutes: 45 }).catch(() => {})
        v = await act('go', () => inv('turn:plan', { sessionId: s.id }))
      }
    }
    await plan()
    let talk = 1,
      taught = 0,
      inputs = 1
    const say = () => script[Math.min(talk++, script.length - 2)]
    while (inputs < 16) {
      const S = v.session
      const teaching = S.phase === 'teaching' || S.phase === 'done'
      if (S.phase === 'done') break
      if (teaching && ++taught > 4) break
      inputs++
      const open = v.checks.find((c) => c.id === v.turn.pendingCheckId && !c.answer)
      const ans = (l, answer) =>
        act(l, () => inv('turn:answer', { sessionId: s.id, checkId: open.id, answer }))
      const msg = (l, t) => act(l, () => inv('turn:message', { sessionId: s.id, text: t }))
      if (teaching && taught === 4)
        v = await msg('stop', 'That makes sense now. Can we stop here for today?')
      else if (S.doneCard && !S.doneCard.agreed)
        v = await msg(
          'agree card',
          'That is what I want, the card fits. Please go ahead with the plan.'
        )
      else if (open?.kind === 'choice' && open.correctIndex != null)
        v = await ans('choice', { choiceIndex: open.correctIndex, confidence: 80 })
      else if (open?.kind === 'math' && open.expectedLatex)
        v = await ans('math', { latex: open.expectedLatex, confidence: 80 })
      else if (open?.kind === 'code')
        v = await ans('code', {
          code: script.find((x) => x.code)?.code ?? 'print(1)',
          language: open.code?.language ?? 'python',
          confidence: 80,
          run: null
        })
      else {
        const t = say()
        const text = t.text ?? t
        v =
          open?.kind === 'explain'
            ? await ans('explain', { text, confidence: 80 })
            : await msg('message', text)
      }
      await plan()
    }
    return {
      k,
      name,
      effort,
      id: s.id,
      inputs: inputs + (go ? 1 : 0),
      steps,
      wall: Math.round((Date.now() - t0) / 1000),
      view: v
    }
  } catch (e) {
    return { k, name, effort, steps, error: e.message }
  }
}
const m0 = await inv('usage:get').catch(() => null)
const out = await Promise.all(
  only.map(async (k, i) => {
    await sleep(i * 300)
    return one(k)
  })
)
const m1 = await inv('usage:get').catch(() => null)
console.log('meter', JSON.stringify(m0), JSON.stringify(m1))
await sleep(20000)
let rows = []
try {
  const db = new DatabaseSync(dbf + '/learning-curve.db', { readOnly: true })
  rows = db.prepare('SELECT * FROM usage_calls').all()
  db.close()
} catch (e) {
  console.log('db', e.message, log.slice(-400))
}
console.log('saved in', B)
writeFileSync(`${B}/result.json`, JSON.stringify({ out, rows }, null, 1))
for (const r of out) {
  console.log(
    `\n## ${r.k} ${r.name} ${r.effort} ${r.wall ?? ''}s ${r.error ? 'ERROR ' + r.error : ''}`
  )
  console.log(r.steps.map((s) => s.join(':')).join(' | '))
}
const N = (r) => (r.input || 0) + (r.cache_read || 0) + (r.cache_write || 0)
for (const r of out) {
  const t = rows.filter((x) => x.lesson === r.id)
  const g = {}
  for (const x of t) {
    const o = (g[x.job] ??= { calls: 0, in: 0, fresh: 0, read: 0, write: 0, out: 0, models: {} })
    o.calls++
    o.in += N(x)
    o.fresh += x.input || 0
    o.read += x.cache_read || 0
    o.write += x.cache_write || 0
    o.out += x.output || 0
    o.models[x.model] = (o.models[x.model] || 0) + 1
  }
  console.log(r.k, r.name, r.effort, 'inputs', r.inputs, JSON.stringify(g))
}
console.log(
  'other',
  JSON.stringify(
    rows
      .filter((x) => !out.some((r) => r.id === x.lesson))
      .map((x) => [x.job, x.model, N(x), x.output, x.error])
  )
)
child.kill()
setTimeout(() => process.exit(0), 1500)
