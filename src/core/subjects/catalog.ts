/**
 * His subjects and their topic lists, as built into the app. On start the catalogue is copied into
 * the database, where he can rename, add and remove topics; a later catalogue only adds topics, so
 * his edits are never undone (see SubjectsRepo.seed).
 *
 * Maths AA HL uses exactly the topic ids, codes and names of his AA HL Tracker, so its imported
 * marks line up. The other lists are drafts written for this app from the IB syllabus outlines and
 * his course folders, in our own words, for him to check.
 */

export interface CatalogTopic {
  id: string
  area: string
  code: string
  name: string
}

export interface CatalogSubject {
  id: string
  name: string
  short: string
  level: 'HL' | 'SL' | 'core'
  colour: string
  /** The subject's row name in the IB grade boundaries PDF (level appended for HL/SL subjects). */
  pdfName: string | null
  grading: 'numeric' | 'letter'
  /** Lower-case words or phrases that name this subject in free text ("maths", "aa hl"), with
   * the Russian forms people write («математика», «по математике»), so a subject written in
   * Russian is still recognised. */
  aliases: string[]
  areas: Array<{ id: string; name: string }>
  topics: CatalogTopic[]
  draft: boolean
}

type Row = [id: string, code: string, area: string, name: string]
const topics = (rows: Row[]): CatalogTopic[] =>
  rows.map(([id, code, area, name]) => ({ id, code, area, name }))

export const CATALOG: CatalogSubject[] = [
  {
    id: 'math-aa-hl',
    name: 'Mathematics: analysis and approaches',
    short: 'Math AA',
    level: 'HL',
    colour: '#A78BFA',
    pdfName: 'MATHEMATICS ANALYSIS AND APPROACHES',
    grading: 'numeric',
    aliases: [
      'mathematics: analysis and approaches',
      'mathematics analysis and approaches',
      'math aa',
      'maths aa',
      'aa hl',
      'mathematics',
      'maths',
      'math',
      'математика',
      'математики',
      'математике',
      'математику',
      'математикой'
    ],
    draft: false,
    areas: [
      { id: 'NA', name: 'Number & algebra' },
      { id: 'FN', name: 'Functions' },
      { id: 'GT', name: 'Geometry & trigonometry' },
      { id: 'CA', name: 'Calculus' },
      { id: 'ST', name: 'Statistics & probability' },
      { id: 'SK', name: 'Exam skills' }
    ],
    topics: topics([
      [
        'n_seq',
        'SL1.2-1.3, 1.8',
        'NA',
        'Sequences & series (arithmetic, geometric, mixed, sum to infinity)'
      ],
      ['n_fin', 'SL1.4', 'NA', 'Finance: compound interest, depreciation, TVM on the GDC'],
      ['n_exp', 'SL1.1, 1.5, 1.7', 'NA', 'Exponents, logarithms & standard form'],
      ['n_bin', 'SL1.9, AHL1.10', 'NA', 'Binomial theorem & counting'],
      ['n_pf', 'AHL1.11', 'NA', 'Partial fractions'],
      [
        'n_cx',
        'AHL1.12-1.14',
        'NA',
        'Complex numbers (Cartesian, polar, De Moivre, conjugate roots)'
      ],
      ['n_prf', 'SL1.6, AHL1.15', 'NA', 'Proof & induction'],
      ['n_sys', 'AHL1.16', 'NA', 'Systems of linear equations (up to 3 × 3)'],
      ['f_lq', 'SL2.1-2.2, 2.6-2.7', 'FN', 'Lines, functions & quadratics'],
      ['f_ci', 'SL2.5, AHL2.14', 'FN', 'Composite & inverse functions'],
      ['f_el', 'SL2.9', 'FN', 'Exponential & logarithmic functions'],
      ['f_tr', 'SL2.3-2.4, 2.11', 'FN', 'Graph sketching & transformations'],
      ['f_pol', 'AHL2.12', 'FN', 'Polynomials: factor theorem, sum & product of roots'],
      ['f_rat', 'SL2.8, AHL2.13', 'FN', 'Rational & reciprocal functions'],
      ['f_ineq', 'SL2.10, AHL2.15-2.16', 'FN', 'Solving equations & inequalities, |f(x)| graphs'],
      ['g_tri', 'SL3.1-3.3', 'GT', 'Triangles & 3D applications (elevation, depression, bearings)'],
      ['g_rad', 'SL3.4', 'GT', 'Radians, arc length, sector area'],
      [
        'g_unit',
        'SL3.5-3.6, AHL3.9-3.11',
        'GT',
        'Unit circle & trig identities (incl. compound angle)'
      ],
      ['g_graph', 'SL3.7', 'GT', 'Trig graphs & modelling'],
      ['g_eq', 'SL3.8', 'GT', 'Solving trig equations'],
      ['g_vec', 'AHL3.12-3.13', 'GT', 'Vectors basics & dot product'],
      ['g_line', 'AHL3.14-3.15', 'GT', 'Lines in 3D'],
      ['g_cross', 'AHL3.16', 'GT', 'Cross product'],
      ['g_plane', 'AHL3.17-3.18', 'GT', 'Planes & intersections'],
      ['c_lim', 'SL5.1, AHL5.12-5.13', 'CA', "Limits, continuity, L'Hôpital"],
      ['c_der', 'SL5.2-5.4, 5.6-5.8', 'CA', 'Derivative rules, tangents, optimisation'],
      ['c_imp', 'AHL5.14', 'CA', 'Implicit differentiation & related rates'],
      ['c_new', 'AHL5.15', 'CA', 'Derivatives of tan, sec, a^x, log_a, inverse trig'],
      ['c_kin', 'SL5.9', 'CA', 'Kinematics'],
      ['c_int', 'SL5.5, 5.10-5.11', 'CA', 'Integration & definite integrals'],
      ['c_adv', 'AHL5.16-5.17', 'CA', 'Substitution, by parts, areas & volumes of revolution'],
      ['c_de', 'AHL5.18', 'CA', 'Differential equations'],
      ['c_mac', 'AHL5.19', 'CA', 'Maclaurin series'],
      ['s_desc', 'SL4.1-4.4, 4.10', 'ST', 'Descriptive statistics, correlation & regression'],
      ['s_prob', 'SL4.5-4.6, 4.11, AHL4.13', 'ST', 'Probability, conditional probability & Bayes'],
      [
        's_dist',
        'SL4.7-4.9, 4.12, AHL4.14',
        'ST',
        'Random variables, binomial & normal distributions'
      ],
      ['sk_sf', 'Skill', 'SK', 'Significant figures & answer format'],
      ['sk_gdc', 'Skill', 'SK', 'GDC fluency (solver, graphs, tables, finance app)'],
      ['sk_cmd', 'Skill', 'SK', 'Command terms & full written working'],
      ['sk_time', 'Skill', 'SK', 'Timed conditions & pacing']
    ])
  },
  {
    id: 'business-hl',
    name: 'Business management',
    short: 'Business',
    level: 'HL',
    colour: '#60A5FA',
    pdfName: 'BUSINESS MANAGEMENT',
    grading: 'numeric',
    aliases: [
      'business management',
      'business',
      'бизнес',
      'бизнеса',
      'бизнесу',
      'бизнесом',
      'бизнесе',
      'бизнес-менеджмент'
    ],
    draft: true,
    areas: [
      { id: 'U1', name: 'Introduction to business' },
      { id: 'U2', name: 'Human resource management' },
      { id: 'U3', name: 'Finance and accounts' },
      { id: 'U4', name: 'Marketing' },
      { id: 'U5', name: 'Operations management' },
      { id: 'SK', name: 'Exam skills' }
    ],
    topics: topics([
      ['bm_1_1', '1.1', 'U1', 'What a business is and the sectors of the economy'],
      ['bm_1_2', '1.2', 'U1', 'Types of business entity'],
      ['bm_1_3', '1.3', 'U1', 'Business objectives, CSR and strategy'],
      ['bm_1_4', '1.4', 'U1', 'Stakeholders and their conflicts'],
      ['bm_1_5', '1.5', 'U1', 'Growth and evolution: economies of scale, mergers, alliances'],
      ['bm_1_6', '1.6', 'U1', 'Multinational companies'],
      ['bm_2_1', '2.1', 'U2', 'Workforce planning and HR'],
      ['bm_2_2', '2.2', 'U2', 'Organisational structure'],
      ['bm_2_3', '2.3', 'U2', 'Leadership and management styles'],
      ['bm_2_4', '2.4', 'U2', 'Motivation and demotivation'],
      ['bm_2_5', '2.5', 'U2', 'Organisational and corporate culture (HL)'],
      ['bm_2_6', '2.6', 'U2', 'Communication'],
      ['bm_2_7', '2.7', 'U2', 'Industrial and employee relations (HL)'],
      ['bm_3_1', '3.1', 'U3', 'Sources of finance'],
      ['bm_3_2', '3.2', 'U3', 'Costs and revenues'],
      ['bm_3_3', '3.3', 'U3', 'Break-even analysis'],
      ['bm_3_4', '3.4', 'U3', 'Final accounts and depreciation'],
      ['bm_3_5', '3.5', 'U3', 'Profitability and liquidity ratios'],
      ['bm_3_6', '3.6', 'U3', 'Efficiency and gearing ratios (HL)'],
      ['bm_3_7', '3.7', 'U3', 'Cash flow and forecasts'],
      ['bm_3_8', '3.8', 'U3', 'Investment appraisal: payback, ARR, NPV'],
      ['bm_3_9', '3.9', 'U3', 'Budgets and variances (HL)'],
      ['bm_4_1', '4.1', 'U4', 'The role of marketing and market share'],
      ['bm_4_2', '4.2', 'U4', 'Marketing planning, segmentation and positioning'],
      ['bm_4_3', '4.3', 'U4', 'Sales forecasting (HL)'],
      ['bm_4_4', '4.4', 'U4', 'Market research and sampling'],
      ['bm_4_5', '4.5', 'U4', 'The marketing mix (the seven Ps)'],
      ['bm_4_6', '4.6', 'U4', 'International marketing (HL)'],
      ['bm_5_1', '5.1', 'U5', 'The role of operations and sustainability'],
      ['bm_5_2', '5.2', 'U5', 'Operations methods'],
      ['bm_5_3', '5.3', 'U5', 'Lean production and quality management'],
      ['bm_5_4', '5.4', 'U5', 'Location'],
      ['bm_5_5', '5.5', 'U5', 'Break-even and production planning'],
      ['bm_5_6', '5.6', 'U5', 'Research and development (HL)'],
      ['bm_5_7', '5.7', 'U5', 'Crisis management and contingency planning (HL)'],
      ['bm_5_8', '5.8', 'U5', 'Management information systems (HL)'],
      [
        'bm_sk_tool',
        'Skill',
        'SK',
        'Business management toolkit (SWOT, STEEPLE, Ansoff, decision trees…)'
      ],
      ['bm_sk_10', 'Skill', 'SK', 'Ten-mark extended answers'],
      ['bm_sk_case', 'Skill', 'SK', 'Paper 1 pre-released case study']
    ])
  },
  {
    id: 'english-a-hl',
    name: 'English A: language and literature',
    short: 'English',
    level: 'HL',
    colour: '#34D399',
    pdfName: 'ENGLISH A: Lang and Lit',
    grading: 'numeric',
    aliases: [
      'english a',
      'language and literature',
      'lang and lit',
      'english',
      'английский',
      'английского',
      'английскому',
      'английским',
      'английском',
      'язык и литература'
    ],
    draft: true,
    areas: [
      { id: 'AE', name: 'Areas of exploration' },
      { id: 'AS', name: 'Assessments' },
      { id: 'SK', name: 'Skills' }
    ],
    topics: topics([
      ['en_rwt', 'Area 1', 'AE', 'Readers, writers and texts'],
      ['en_ts', 'Area 2', 'AE', 'Time and space'],
      ['en_int', 'Area 3', 'AE', 'Intertextuality: connecting texts'],
      ['en_p1', 'Paper 1', 'AS', 'Paper 1: guided analysis of non-literary texts'],
      ['en_p2', 'Paper 2', 'AS', 'Paper 2: comparative essay on two works'],
      ['en_io', 'IO', 'AS', 'Individual oral on a global issue'],
      ['en_hle', 'HL essay', 'AS', 'HL essay'],
      ['en_choices', 'Skill', 'SK', 'Analysing authorial choices and their effects'],
      ['en_nonlit', 'Skill', 'SK', 'Text types and conventions of non-literary texts'],
      ['en_context', 'Skill', 'SK', 'Historical and cultural context'],
      ['en_argument', 'Skill', 'SK', 'Building a thesis and structuring an argument']
    ])
  },
  {
    id: 'cs-sl',
    name: 'Computer science',
    short: 'CS',
    level: 'SL',
    colour: '#FB923C',
    pdfName: 'COMPUTER SC.',
    grading: 'numeric',
    aliases: [
      'computer science',
      'comp sci',
      'cs',
      'информатика',
      'информатики',
      'информатике',
      'информатику',
      'информатикой'
    ],
    draft: true,
    areas: [
      { id: 'A', name: 'Concepts of computer science' },
      { id: 'B', name: 'Computational thinking and problem-solving' },
      { id: 'SK', name: 'Skills and assessment' }
    ],
    topics: topics([
      ['cs_a1_1', 'A1.1', 'A', 'Computer hardware and how it operates'],
      ['cs_a1_2', 'A1.2', 'A', 'Data representation and computer logic'],
      ['cs_a1_3', 'A1.3', 'A', 'Operating systems and control systems'],
      ['cs_a1_4', 'A1.4', 'A', 'Translation: compilers and interpreters'],
      ['cs_a2_1', 'A2.1', 'A', 'Network fundamentals'],
      ['cs_a2_2', 'A2.2', 'A', 'Network architecture'],
      ['cs_a2_3', 'A2.3', 'A', 'Data transmission'],
      ['cs_a2_4', 'A2.4', 'A', 'Network security'],
      ['cs_a3_1', 'A3.1', 'A', 'Database fundamentals'],
      ['cs_a3_2', 'A3.2', 'A', 'Database design and normalisation'],
      ['cs_a3_3', 'A3.3', 'A', 'Database programming in SQL'],
      ['cs_a4_1', 'A4.1', 'A', 'Machine learning fundamentals'],
      ['cs_a4_3', 'A4.3', 'A', 'Machine learning approaches'],
      ['cs_a4_4', 'A4.4', 'A', 'Ethics of machine learning'],
      ['cs_b1_1', 'B1.1', 'B', 'Approaches to computational thinking'],
      ['cs_b2_1', 'B2.1', 'B', 'Programming fundamentals: variables, types, strings'],
      ['cs_b2_2', 'B2.2', 'B', 'Data structures: lists, arrays, stacks, queues'],
      ['cs_b2_3', 'B2.3', 'B', 'Programming constructs: selection, loops, functions'],
      ['cs_b2_4', 'B2.4', 'B', 'Algorithms: searching, sorting, efficiency'],
      ['cs_b2_5', 'B2.5', 'B', 'File processing'],
      ['cs_b3_1', 'B3.1', 'B', 'Object-oriented programming with a single class'],
      ['cs_b_gui', 'Skill', 'SK', 'User interfaces (Tkinter)'],
      ['cs_p1_case', 'Paper 1', 'SK', 'Paper 1 case study'],
      ['cs_ia', 'IA', 'SK', 'Internal assessment: the computational solution']
    ])
  },
  {
    id: 'spanish-b-sl',
    name: 'Spanish B',
    short: 'Spanish',
    level: 'SL',
    colour: '#FBBF24',
    pdfName: 'SPANISH B',
    grading: 'numeric',
    aliases: [
      'spanish b',
      'spanish',
      'español',
      'espanol',
      'испанский',
      'испанского',
      'испанскому',
      'испанским',
      'испанском'
    ],
    draft: true,
    areas: [
      { id: 'TH', name: 'Themes' },
      { id: 'AS', name: 'Assessments' },
      { id: 'LG', name: 'Language' }
    ],
    topics: topics([
      ['es_ident', 'Theme', 'TH', 'Identities'],
      ['es_exp', 'Theme', 'TH', 'Experiences'],
      ['es_ing', 'Theme', 'TH', 'Human ingenuity'],
      ['es_soc', 'Theme', 'TH', 'Social organisation'],
      ['es_plan', 'Theme', 'TH', 'Sharing the planet'],
      ['es_p1', 'Paper 1', 'AS', 'Paper 1: writing (text types)'],
      ['es_p2l', 'Paper 2', 'AS', 'Paper 2: listening'],
      ['es_p2r', 'Paper 2', 'AS', 'Paper 2: reading comprehension'],
      ['es_io', 'IA', 'AS', 'Individual oral'],
      ['es_gram', 'Skill', 'LG', 'Grammar and tenses'],
      ['es_conn', 'Skill', 'LG', 'Connectors and cohesion'],
      ['es_vocab', 'Skill', 'LG', 'Vocabulary by theme']
    ])
  },
  {
    id: 'physics-sl',
    name: 'Physics',
    short: 'Physics',
    level: 'SL',
    colour: '#F87171',
    pdfName: 'PHYSICS',
    grading: 'numeric',
    aliases: ['physics', 'физика', 'физики', 'физике', 'физику', 'физикой'],
    draft: true,
    areas: [
      { id: 'A', name: 'Space, time and motion' },
      { id: 'B', name: 'The particulate nature of matter' },
      { id: 'C', name: 'Wave behaviour' },
      { id: 'D', name: 'Fields' },
      { id: 'E', name: 'Nuclear and quantum physics' },
      { id: 'SK', name: 'Skills' }
    ],
    topics: topics([
      ['ph_a1', 'A.1', 'A', 'Kinematics'],
      ['ph_a2', 'A.2', 'A', 'Forces and momentum'],
      ['ph_a3', 'A.3', 'A', 'Work, energy and power'],
      ['ph_b1', 'B.1', 'B', 'Thermal energy transfers'],
      ['ph_b2', 'B.2', 'B', 'Greenhouse effect'],
      ['ph_b3', 'B.3', 'B', 'Gas laws'],
      ['ph_b5', 'B.5', 'B', 'Current and circuits'],
      ['ph_c1', 'C.1', 'C', 'Simple harmonic motion'],
      ['ph_c2', 'C.2', 'C', 'Wave model'],
      ['ph_c3', 'C.3', 'C', 'Wave phenomena'],
      ['ph_c4', 'C.4', 'C', 'Standing waves and resonance'],
      ['ph_c5', 'C.5', 'C', 'Doppler effect'],
      ['ph_d1', 'D.1', 'D', 'Gravitational fields'],
      ['ph_d2', 'D.2', 'D', 'Electric and magnetic fields'],
      ['ph_d3', 'D.3', 'D', 'Motion in electromagnetic fields'],
      ['ph_e1', 'E.1', 'E', 'Structure of the atom'],
      ['ph_e3', 'E.3', 'E', 'Radioactive decay'],
      ['ph_e4', 'E.4', 'E', 'Fission'],
      ['ph_e5', 'E.5', 'E', 'Fusion and stars'],
      ['ph_meas', 'Skill', 'SK', 'Measurements and uncertainties'],
      ['ph_data', 'Skill', 'SK', 'Data-based questions and graphs']
    ])
  }
]
