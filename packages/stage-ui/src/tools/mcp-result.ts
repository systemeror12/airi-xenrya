import type { ToolResultPartContent } from '@xsai/text'

import type { McpCallToolResult, McpDiscoveryResult } from './mcp-client'

import { errorMessageFrom } from '@moeru/std'

export function formatMcpDiscoveryError(text: string): string {
  return JSON.stringify({
    isError: true,
    content: [{ type: 'text', text }],
  })
}

export function formatMcpDiscoveryResult(result: McpDiscoveryResult): string {
  if (result.ok)
    return JSON.stringify(result.tools)
  if (result.reason === 'unavailable')
    return formatMcpDiscoveryError(`MCP tool is unavailable or disabled: ${result.name}`)
  if (result.reason === 'empty')
    return 'No MCP tools are available. Do not retry discovery during this assistant turn.'
  return formatMcpDiscoveryError(`MCP tool discovery failed: ${result.message}`)
}

/** Keeps `isError`, `structuredContent`, and `dispatchOutcome` readable to the model alongside image parts. */
export function projectMcpToolResult(result: McpCallToolResult): string | ToolResultPartContent[] {
  if (!result.content?.some(part => part.type === 'image'))
    return JSON.stringify(result)

  const { content, ...metadata } = result
  const parts = content.map<ToolResultPartContent>((part) => {
    if (part.type === 'image') {
      if (typeof part.data !== 'string' || !part.data || typeof part.mimeType !== 'string' || !/^image\/[\w.+-]+$/i.test(part.mimeType))
        return { type: 'text', text: 'The MCP server returned an invalid image block.' }
      return { type: 'image', data: `data:${part.mimeType};base64,${part.data}` }
    }
    if (part.type === 'text' && typeof part.text === 'string')
      return { type: 'text', text: part.text }
    return { type: 'text', text: JSON.stringify(part) }
  })
  if (Object.keys(metadata).length > 0)
    parts.push({ type: 'text', text: JSON.stringify(metadata) })
  return parts
}

export function formatMcpCallRejection(error: unknown): string | ToolResultPartContent[] {
  return projectMcpToolResult({
    dispatchOutcome: 'failed_before_dispatch',
    isError: true,
    content: [{ type: 'text', text: errorMessageFrom(error) ?? 'Unknown error.' }],
  })
}

export type ParsedMcpProxyArguments
  = | { ok: true, arguments: Record<string, unknown> }
    | { ok: false, error: unknown }

export function parseMcpProxyArguments(argumentsJson: string): ParsedMcpProxyArguments {
  if (!argumentsJson)
    return { ok: true, arguments: {} }

  try {
    const parsed: unknown = JSON.parse(argumentsJson)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
      return { ok: false, error: new Error('MCP tool arguments must be a JSON object.') }
    return { ok: true, arguments: parsed as Record<string, unknown> }
  }
  catch (error) {
    return { ok: false, error }
  }
}
