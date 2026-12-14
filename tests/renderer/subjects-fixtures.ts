import type { SubjectWithTopics, Topic } from '../../src/shared/ipc'

const topic = (
  id: string,
  subjectId: string,
  area: string,
  areaName: string,
  name: string,
  code = ''
): Topic => ({
  id,
  subjectId,
  area,
  areaName,
  code,
  name,
  position: 0,
  draft: false,
  edited: false
})

export const subjectsList = (): SubjectWithTopics[] => [
  {
    id: 'math-aa-hl',
    name: 'Mathematics: analysis and approaches',
    short: 'Math AA',
    level: 'HL',
    colour: '#A78BFA',
    pdfName: 'MATHEMATICS ANALYSIS AND APPROACHES',
    grading: 'numeric',
    position: 0,
    draft: false,
    track: false,
    topics: [
      topic('n_seq', 'math-aa-hl', 'NA', 'Number & algebra', 'Sequences & series', 'SL1.2'),
      topic('g_line', 'math-aa-hl', 'GT', 'Geometry & trigonometry', 'Lines in 3D', 'AHL3.14'),
      topic(
        'g_plane',
        'math-aa-hl',
        'GT',
        'Geometry & trigonometry',
        'Planes & intersections',
        'AHL3.17'
      )
    ]
  },
  {
    id: 'physics-sl',
    name: 'Physics',
    short: 'Physics',
    level: 'SL',
    colour: '#F87171',
    pdfName: 'PHYSICS',
    grading: 'numeric',
    position: 1,
    draft: true,
    track: false,
    topics: [topic('ph_a1', 'physics-sl', 'A', 'Space, time and motion', 'Kinematics', 'A.1')]
  }
]
