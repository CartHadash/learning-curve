/** An inbox item: new photos (grouped) or a PDF from a watched folder. */
export type InboxStatus = 'new' | 'used' | 'filed' | 'dismissed'

export interface InboxItem {
  id: number
  folder: string
  kind: 'photos' | 'pdf'
  subjectId: string | null
  status: InboxStatus
  createdAt: number
  /** His caption, when it came from Telegram. */
  note: string | null
  /** In arrival order; `upload` is the app's own copy of a photo (null for PDFs). */
  files: Array<{ path: string; upload: string | null; addedAt: number }>
}
