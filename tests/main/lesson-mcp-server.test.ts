import { afterEach, describe, expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { startLessonMcpServer, type LessonMcpServer } from '../../src/main/ai/lesson-mcp-server'
import { TOOL_DESCRIPTIONS, type ToolName } from '../../src/core/engine/tool-schemas'

const open: LessonMcpServer[] = []
const clients: Client[] = []
afterEach(async () => {
  for (const c of clients.splice(0)) await c.close().catch(() => undefined)
  for (const s of open.splice(0)) await s.close()
})

async function start(
  tools: ToolName[],
  onToolCall = vi.fn(async () => ({ text: 'ok' }))
): Promise<{ server: LessonMcpServer; onToolCall: typeof onToolCall }> {
  const server = await startLessonMcpServer({ tools, onToolCall })
  open.push(server)
  return { server, onToolCall }
}
async function connect(server: LessonMcpServer): Promise<Client> {
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(server.url), {
      requestInit: { headers: { Authorization: `Bearer ${server.token}` } }
    })
  )
  clients.push(client)
  return client
}

describe('lesson MCP server', () => {
  it('lists only the offered tools, with their descriptions', async () => {
    const { server } = await start(['ask_question', 'lesson_done'])
    const { tools } = await (await connect(server)).listTools()
    expect(tools.map((t) => t.name).sort()).toEqual(['ask_question', 'lesson_done'])
    for (const t of tools) expect(t.description).toBe(TOOL_DESCRIPTIONS[t.name as ToolName])
  })

  it('answers a call with the picture and the text', async () => {
    const { server, onToolCall } = await start(
      ['ask_question'],
      vi.fn(async () => ({
        text: 'ok',
        image: { mediaType: 'image/png' as const, base64: 'AAAA' }
      }))
    )
    const r = await (
      await connect(server)
    ).callTool({
      name: 'ask_question',
      arguments: { words: 'Here is the next one.', question: 'Why?' }
    })
    expect(r.content).toEqual([
      { type: 'image', data: 'AAAA', mimeType: 'image/png' },
      { type: 'text', text: 'ok' }
    ])
    expect(onToolCall).toHaveBeenCalledWith('ask_question', {
      words: 'Here is the next one.',
      question: 'Why?'
    })
  })

  it('treats a null optional field as left out (GPT sends null where Claude omits it)', async () => {
    const { server, onToolCall } = await start(['ask_question'])
    const r = await (
      await connect(server)
    ).callTool({
      name: 'ask_question',
      arguments: { words: 'Next one.', question: 'Which level?', options: null, single: null }
    })
    expect(r.isError).toBeFalsy()
    expect(onToolCall).toHaveBeenCalledWith('ask_question', {
      words: 'Next one.',
      question: 'Which level?'
    })
  })

  it('refuses arguments its schema rejects', async () => {
    const { server, onToolCall } = await start(['ask_question'])
    const r = await (
      await connect(server)
    ).callTool({ name: 'ask_question', arguments: { question: 5 } })
    expect(r.isError).toBe(true)
    expect(onToolCall).not.toHaveBeenCalled()
  })

  it('refuses a missing or wrong token, another host and another path', async () => {
    const { server, onToolCall } = await start(['ask_question'])
    const port = new URL(server.url).port
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    const post = (url: string, headers: Record<string, string>): Promise<number> =>
      fetch(url, {
        method: 'POST',
        body,
        headers: { 'content-type': 'application/json', ...headers }
      }).then((r) => r.status)
    expect(await post(server.url, {})).toBe(401)
    expect(await post(server.url, { Authorization: 'Bearer wrong' })).toBe(401)
    // fetch forbids overriding Host, so send the request by hand.
    const { request } = await import('node:http')
    const status = await new Promise<number>((resolve, reject) => {
      const rq = request(
        server.url,
        {
          method: 'POST',
          headers: { Host: `localhost:${port}`, Authorization: `Bearer ${server.token}` }
        },
        (res) => resolve(res.statusCode ?? 0)
      )
      rq.on('error', reject)
      rq.end(body)
    })
    expect(status).toBe(403)
    expect(
      await post(`http://127.0.0.1:${port}/other`, { Authorization: `Bearer ${server.token}` })
    ).toBe(404)
    expect(onToolCall).not.toHaveBeenCalled()
  })

  it('listens on 127.0.0.1 only', async () => {
    const { server } = await start(['ask_question'])
    expect(new URL(server.url).hostname).toBe('127.0.0.1')
  })

  it('close frees the port', async () => {
    const { server } = await start(['ask_question'])
    await server.close()
    await expect(fetch(server.url, { method: 'POST' })).rejects.toThrow()
    await expect(server.close()).resolves.toBeUndefined()
  })

  it('two servers get different ports and tokens', async () => {
    const a = (await start(['ask_question'])).server
    const b = (await start(['ask_question'])).server
    expect(a.url).not.toBe(b.url)
    expect(a.token).not.toBe(b.token)
  })

  it('survives a malformed request target and keeps serving', async () => {
    const { server } = await start(['ask_question'])
    const { connect: dial } = await import('node:net')
    const port = Number(new URL(server.url).port)
    const reply = await new Promise<string>((resolve, reject) => {
      const sock = dial(port, '127.0.0.1', () =>
        sock.write(`GET http://[ HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n\r\n`)
      )
      let data = ''
      sock.on('data', (d) => (data += d))
      sock.on('end', () => resolve(data))
      sock.on('error', reject)
    })
    expect(reply.split('\r\n')[0]).toContain(' 404')
    expect((await (await connect(server)).listTools()).tools).toHaveLength(1)
  })

  it('serves several sessions, and close refuses them all', async () => {
    const { server, onToolCall } = await start(['ask_question'])
    const a = await connect(server)
    const b = await connect(server)
    for (const c of [a, b]) {
      expect((await c.listTools()).tools).toHaveLength(1)
      await c.callTool({ name: 'ask_question', arguments: { words: 'W', question: 'Why?' } })
    }
    expect(onToolCall).toHaveBeenCalledTimes(2)
    await server.close()
    await expect(a.listTools()).rejects.toThrow()
    await expect(b.listTools()).rejects.toThrow()
  })
})
