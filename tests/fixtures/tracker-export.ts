/** A made-up AA HL Tracker export, in the shape the tracker artifact stores. Invented data. */
export const trackerExport = (): Record<string, Record<string, Record<string, unknown>>> => ({
  papers: {
    'P1-20': {
      name: 'Paper 1 (20 min)',
      code: 'P1-20',
      kind: 'custom',
      date: '2026-09-01',
      got: 14,
      max: 20,
      tAllowed: 20,
      tUsed: 22,
      calc: 'none',
      timed: true,
      well: 'Clean algebra throughout.',
      improve: 'Lost the last part of the vectors question.',
      tp: { g_line: [2, 4], n_seq: [12, 16], zz_bad: [1, 1] },
      ts: 1
    },
    'P2-30': {
      name: 'Paper 2 (30 min)',
      code: 'P2-30',
      kind: 'custom',
      date: '2026-09-08',
      got: 20,
      max: 30,
      calc: 'gdc',
      timed: false,
      tp: { c_der: [20, 30] },
      ts: 2
    },
    BROKEN: { name: 'No marks at all', date: '2026-09-09' }
  },
  topics: {
    g_line: { may: 'weak', sev: 2, note: 'Mixes up direction and position vectors.' },
    n_cx: {
      may: 'strong',
      note: 'Fine.',
      sug: { v: 3, why: 'Lost marks on the Argand question.' }
    },
    zz_gone: { note: 'A topic the app does not know.' }
  },
  assessments: {
    'mock-1': {
      name: 'Autumn mock',
      date: '2026-10',
      kind: 'done',
      p1: { got: 40, max: 80 },
      p2: { got: 50, max: 80 },
      reported: '5',
      note: 'Made-up mock.'
    }
  },
  questions: { q1: { topics: ['g_line'], conf: 2 } },
  exams: {},
  settings: { main: { target: 7, bounds: { 7: 78 } } }
})
