/**
 * The lesson tools for one Codex run, served over streamable HTTP on 127.0.0.1 only. Every request
 * needs the run's random bearer token (compared in constant time); nothing is logged.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import type { ZodRawShape } from 'zod'
import { TOOL_DESCRIPTIONS, TOOL_SHAPES, type ToolName } from '../../core/engine/tool-schemas'
import { toolContent } from '../engine/lesson-tools'
import { tidyToolArgs } from '../../core/engine/tidy-tool-args'
import type { TurnRequest } from '../engine/model-backend'

export interface LessonMcpServer {
  url: string
  token: string
  close(): Promise<void>
}

function tokenMatches(header: string | undefined, token: string): boolean {
  const given = Buffer.from(header ?? '')
  const want = Buffer.from(`Bearer ${token}`)
  return given.length === want.length && timingSafeEqual(given, want)
}

function refuse(res: ServerResponse, status: number): void {
  res.writeHead(status).end()
}

export async function startLessonMcpServer(o: {
  tools: readonly ToolName[]
  onToolCall: TurnRequest['onToolCall']
  token?: string
}): Promise<LessonMcpServer> {
  const token = o.token ?? randomBytes(32).toString('hex')
  const sessions = new Map<string, StreamableHTTPServerTransport>()
  const live = new Set<{ mcp: McpServer; transport: StreamableHTTPServerTransport }>()
  /** One MCP server and transport per session, all serving the same tools. */
  const makeSession = async (): Promise<StreamableHTTPServerTransport> => {
    const mcp = new McpServer({ name: 'learning', version: '1.0.0' })
    // GPT sends null for an optional field it leaves out; the SDK's own check would refuse it
    // before the call reaches us. Nulls are dropped first, then the SDK checks as before. The
    // method is the SDK's (1.32), not public API: the server test fails loudly if it moves.
    const sdk = mcp as unknown as {
      validateToolInput: (tool: unknown, args: unknown, name: string) => Promise<unknown>
    }
    const check = sdk.validateToolInput.bind(mcp)
    sdk.validateToolInput = (tool, args, name) => check(tool, tidyToolArgs(args), name)
    for (const name of o.tools)
      mcp.registerTool(
        name,
        { description: TOOL_DESCRIPTIONS[name], inputSchema: TOOL_SHAPES[name] as ZodRawShape },
        async (args: unknown) => toolContent(await o.onToolCall(name, args))
      )
    const transport: StreamableHTTPServerTransport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (id) => {
        sessions.set(id, transport)
      }
    })
    transport.onclose = () => {
      if (transport.sessionId) sessions.delete(transport.sessionId)
    }
    const entry = { mcp, transport }
    live.add(entry)
    await mcp.connect(transport)
    return transport
  }

  const answer = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (req.headers.host !== host) return refuse(res, 403)
    if ((req.url ?? '').split('?')[0] !== '/mcp') return refuse(res, 404)
    if (!tokenMatches(req.headers.authorization, token)) return refuse(res, 401)
    const sid = req.headers['mcp-session-id']
    if (typeof sid === 'string') {
      const known = sessions.get(sid)
      if (!known) return refuse(res, 404)
      return known.handleRequest(req, res)
    }
    // No session yet: only an initialize makes one; anything else the transport answers 400.
    const fresh = await makeSession()
    await fresh.handleRequest(req, res)
    if (!fresh.sessionId) await fresh.close().catch(() => undefined)
  }

  const http = createServer((req: IncomingMessage, res: ServerResponse) => {
    answer(req, res).catch(() => {
      if (!res.headersSent) refuse(res, 500)
      else res.end()
    })
  })
  let host = ''
  await new Promise<void>((resolve, reject) => {
    http.once('error', reject)
    http.listen(0, '127.0.0.1', resolve)
  })
  const port = (http.address() as AddressInfo).port
  host = `127.0.0.1:${port}`

  let closing: Promise<void> | null = null
  return {
    url: `http://${host}/mcp`,
    token,
    close: () =>
      (closing ??= (async () => {
        await new Promise<void>((resolve) => {
          http.close(() => resolve())
          http.closeAllConnections()
        })
        for (const { mcp, transport } of live) {
          await transport.close().catch(() => undefined)
          await mcp.close().catch(() => undefined)
        }
      })())
  }
}
