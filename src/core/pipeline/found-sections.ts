/** How find_sections answers: one line per section of his notes, slides and photos. */

export interface FoundSection {
  fileId: number
  title: string
  from: number
  to: number
  topic: string
}

export function formatSections(
  sections: FoundSection[],
  fileName: (fileId: number) => string
): string {
  if (!sections.length)
    return 'No sections of his notes, slides or photos match that. Try fewer filters, or search_library.'
  return [
    'Sections of his notes, slides and photos (file number, name, pages: title, topic):',
    ...sections.map(
      (s) =>
        `file ${s.fileId}, ${fileName(s.fileId)}, ${s.from === s.to ? `page ${s.from}` : `pages ${s.from}-${s.to}`}: ${s.title || '(no title)'}, ${s.topic || 'no topic'}`
    ),
    '',
    'Read one with read_pages (file number and pages), or look at a photo or page with view_page.'
  ].join('\n')
}
