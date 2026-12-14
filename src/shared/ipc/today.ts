/** IPC channels for deadlines, the inbox, Telegram and the daily brief. Combined into IpcContract in ../ipc.ts. */
import type { InboxItem } from '../../core/inbox/types'
import type { TodayView } from '../../core/today/view'
import type { DeadlineRow } from '../../core/today/deadlines'

export interface TodayChannels {
  /** The inbox (photos and PDFs from his Telegram bot) and what its items can go to. */
  'inbox:list': {
    req: void
    res: {
      items: InboxItem[]
      pending: Array<{ sessionId: string; title: string }>
      /** All new items, for the sidebar count (the list stops at 200). */
      newCount: number
      papers: Array<{
        id: string
        title: string
        questions: Array<{ id: string; position: number }>
      }>
    }
  }
  'inbox:status': { req: { id: number; status: 'new' | 'filed' | 'dismissed' }; res: void }
  'inbox:subject': { req: { id: number; subjectId: string | null }; res: void }
  /** Adds the item's photos to a paper he sat on paper, each under its question. */
  'inbox:to-paper': {
    req: { id: number; paperId: string; assign: Array<{ upload: string; questionId: string }> }
    res: { attemptId: string }
  }
  /** Marks the item used and returns it, for answering a check or importing a past paper. */
  'inbox:use': { req: { id: number }; res: InboxItem }
  /** His Telegram bot: whether a token is saved, the linked chat, a chat asking to link. */
  'telegram:status': {
    req: void
    res: {
      hasToken: boolean
      botName: string | null
      linked: boolean
      chatName: string | null
      candidate: { chatId: number; name: string } | null
      error: string | null
    }
  }
  /** Checks the bot token with Telegram and stores it encrypted. */
  'telegram:set-token': { req: { token: string }; res: void }
  /** Links the chat he was shown (refused if a different chat has asked since). */
  'telegram:link': { req: { chatId: number }; res: void }
  /** Forgets the token, the chat and where polling had got to. */
  'telegram:unlink': { req: void; res: void }
  /** Everything the Today panel shows. */
  /** The Deadlines tab: Toddle's and his own, from today on (holidays and hidden ones left out). */
  'deadlines:list': { req: void; res: DeadlineRow[] }
  'deadlines:add': {
    req: { title: string; due: string; subjectId: string | null }
    res: DeadlineRow[]
  }
  'deadlines:update': {
    req: { id: number; title: string; due: string; subjectId: string | null }
    res: DeadlineRow[]
  }
  'deadlines:remove': { req: { id: number }; res: DeadlineRow[] }
  /** A Toddle item he says is not a deadline. */
  'deadlines:hide': { req: { uid: string }; res: DeadlineRow[] }
  /** Undoes "Not a deadline". */
  'deadlines:unhide': { req: { uid: string }; res: DeadlineRow[] }
  /** Sets the subject of a deadline in the list by its row key; null means none (2026-12-07). */
  'deadlines:set-subject': { req: { key: string; subjectId: string | null }; res: DeadlineRow[] }
  'today:get': { req: void; res: TodayView }
  'today:set': { req: { examDate: string }; res: TodayView }
  /** Checks his Toddle calendar link, stores it encrypted and fetches the deadlines. */
  'toddle:connect': { req: { url: string }; res: TodayView }
  'toddle:disconnect': { req: void; res: TodayView }
  'toddle:refresh': { req: void; res: TodayView }
  /** The daily brief's settings, and whether a Telegram bot is linked. */
  'brief:get': {
    req: void
    res: {
      on: boolean
      time: string
      mac: boolean
      telegram: boolean
      lastSent: string | null
      lastSentAt: string | null
      telegramLinked: boolean
    }
  }
  'brief:set': {
    req: { on?: boolean; time?: string; mac?: boolean; telegram?: boolean }
    res: TodayChannels['brief:get']['res']
  }
  /** Sends today's brief now, even if it went this morning. */
  'brief:send-now': { req: void; res: { sent: Array<'mac' | 'telegram'>; skipped: string | null } }
}
