import type { McpExecutionOptions, McpToolRuntime } from './mcp-client'

import { describe, expect, it, vi } from 'vitest'

import { McpToolClient } from './mcp-client'

function createRuntime(): McpToolRuntime {
  return {
    listTools: vi.fn(async () => []),
    callTool: vi.fn(async () => ({ content: [{ type: 'text', text: 'ok' }] })),
  }
}

function turnOptions(sessionId: string, turnId?: string): McpExecutionOptions {
  return { callId: 'client-call', attribution: { sessionId, turnId } }
}

describe('mcp tool client', () => {
  it('filters disabled and out-of-scope tools during discovery and blocks same-turn repeats after empty results', async () => {
    const runtime = createRuntime()
    const allowed = {
      serverName: 'filesystem',
      name: 'filesystem::search',
      toolName: 'search',
      exposure: 'router-only' as const,
      inputSchema: { type: 'object', properties: {} },
    }
    const disabled = {
      serverName: 'filesystem',
      name: 'filesystem::delete',
      toolName: 'delete',
      exposure: 'disabled' as const,
      inputSchema: { type: 'object', properties: {} },
    }
    const otherServer = {
      serverName: 'internal',
      name: 'internal::exec',
      toolName: 'exec',
      exposure: 'router-only' as const,
      inputSchema: { type: 'object', properties: {} },
    }
    vi.mocked(runtime.listTools)
      .mockResolvedValueOnce([allowed, disabled, otherServer])
      .mockResolvedValueOnce([])

    const client = new McpToolClient(runtime, { proxyServers: ['filesystem'] })

    expect(JSON.parse(await client.discover(null, turnOptions('s1', 't1')))).toEqual([allowed])
    expect(JSON.parse(await client.discover('internal::exec', turnOptions('s1', 't1')))).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: 'MCP tool is unavailable or disabled: internal::exec' }],
    })
    expect(runtime.listTools).toHaveBeenCalledTimes(1)

    expect(await client.discover(null, turnOptions('s1', 't2'))).toBe('No MCP tools are available. Do not retry discovery during this assistant turn.')
    expect(JSON.parse(await client.discover(null, turnOptions('s1', 't2')))).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: expect.stringContaining('already ended for this assistant turn') }],
    })
    expect(runtime.listTools).toHaveBeenCalledTimes(2)
  })

  it('projects image results with metadata and classifies pre-dispatch and unknown call failures', async () => {
    const runtime = createRuntime()
    vi.mocked(runtime.callTool)
      .mockResolvedValueOnce({
        dispatchOutcome: 'response_received',
        content: [
          { type: 'text', text: 'Captured.' },
          { type: 'image', data: 'aW1hZ2U=', mimeType: 'image/png' },
        ],
      })
      .mockRejectedValueOnce(new Error('Transport dropped.'))

    const client = new McpToolClient(runtime, { proxyServers: ['filesystem'] })

    const imageResult = await client.invoke({ name: 'filesystem::capture', arguments: {} }, { callId: 'img' })
    expect(imageResult).toEqual([
      { type: 'text', text: 'Captured.' },
      { type: 'image', data: 'data:image/png;base64,aW1hZ2U=' },
      { type: 'text', text: JSON.stringify({ dispatchOutcome: 'response_received' }) },
    ])

    const unknownResult = await client.invoke({ name: 'filesystem::write', arguments: {} }, { callId: 'err' })
    expect(JSON.parse(String(unknownResult))).toEqual({
      dispatchOutcome: 'outcome_unknown',
      isError: true,
      content: [{ type: 'text', text: 'Transport dropped.' }],
    })

    const abortedResult = await client.invokeProxy(
      'filesystem::read',
      '{}',
      { callId: 'abort', signal: AbortSignal.abort(new Error('Stopped.')) },
    )
    expect(JSON.parse(String(abortedResult))).toEqual({
      dispatchOutcome: 'failed_before_dispatch',
      isError: true,
      content: [{ type: 'text', text: 'Stopped.' }],
    })

    const outOfScopeResult = await client.invokeProxy('internal::exec', '{}', { callId: 'scope' })
    expect(JSON.parse(String(outOfScopeResult))).toMatchObject({
      dispatchOutcome: 'failed_before_dispatch',
      isError: true,
    })

    const invalidArgsResult = await client.invokeProxy('filesystem::read', '[]', { callId: 'args' })
    expect(JSON.parse(String(invalidArgsResult))).toEqual({
      dispatchOutcome: 'failed_before_dispatch',
      isError: true,
      content: [{ type: 'text', text: 'MCP tool arguments must be a JSON object.' }],
    })
    expect(runtime.callTool).toHaveBeenCalledTimes(2)
  })
})
