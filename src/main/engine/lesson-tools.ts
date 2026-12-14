import type { ToolResult } from './model-backend'

/** What a lesson tool answers with: the picture first (if any), then the text. */
export function toolContent(r: ToolResult): {
  content: Array<{ type: 'image'; data: string; mimeType: string } | { type: 'text'; text: string }>
  isError?: boolean
} {
  return {
    content: [
      ...(r.image
        ? [{ type: 'image' as const, data: r.image.base64, mimeType: r.image.mediaType }]
        : []),
      { type: 'text' as const, text: r.text }
    ],
    isError: r.isError
  }
}
