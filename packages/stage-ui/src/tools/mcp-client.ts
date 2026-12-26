import type { ToolExecuteOptions, ToolResultPartContent } from '@xsai/text'

import type { ToolAttributionContext } from '../types/chat'
import type { McpToolDescriptor } from '../types/mcp'

import { errorMessageFrom } from '@moeru/std'

export type { McpToolDescriptor } from '../types/mcp'

export interface McpCallToolPayload {
  /** Exact descriptor name in `<serverName>::<toolName>` format. */
  name: string
  arguments?: Record<string, unknown>
}

/** Application execution context. It is separate from the model-facing MCP argument JSON. */
export interface McpExecutionOptions extends ToolExecuteOptions {
  attribution?: ToolAttributionContext & { toolCallId?: string }
}

/** Describes whether the MCP transport returned a response for one call. */
export type McpDispatchOutcome = 'response_received' | 'failed_before_dispatch' | 'outcome_unknown'

export interface McpCallToolResult {
  content?: Array<Record<string, unknown>>
  structuredContent?: Record<string, unknown>
  toolResult?: unknown
  isError?: boolean
  /** `outcome_unknown` means that the call can have produced an external side effect. */
  dispatchOutcome?: McpDispatchOutcome
}

/**
 * Transport contract for MCP tool discovery and invocation.
 *
 * The Host enforces tool availability and permission on each `callTool`.
 * Do not retry `callTool` when the outcome is unknown, because it can produce side effects.
 */
export interface McpToolRuntime {
  listTools: (name?: string) => Promise<McpToolDescriptor[]>
  callTool: (payload: McpCallToolPayload, options?: McpExecutionOptions) => Promise<McpCallToolResult>
}

export interface McpToolClientOptions {
  /** Limits routed discovery and invocation to these server names. */
  proxyServers?: readonly string[]
}

/** Limits the memory of one client in a long-lived session. The oldest outcome leaves first. */
const MAX_ENDED_DISCOVERIES = 256

function formatCallError(dispatchOutcome: McpDispatchOutcome, error: unknown): string {
  const result: McpCallToolResult = {
    dispatchOutcome,
    isError: true,
    content: [{ type: 'text', text: errorMessageFrom(error) ?? 'Unknown error.' }],
  }
  return JSON.stringify(result)
}

function formatDiscoveryError(text: string): string {
  return JSON.stringify({
    isError: true,
    content: [{ type: 'text', text }],
  })
}

/**
 * Returns an MCP result in the `@xsai/text` tool-result shape: a string, or text and image parts.
 *
 * A result with an image keeps its parts, plus one text part with the result metadata (`isError`,
 * `structuredContent`, and `dispatchOutcome`). Any other result is one JSON string, so the model
 * still reads that metadata.
 */
function projectMcpToolResult(result: McpCallToolResult): string | ToolResultPartContent[] {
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

/** Scoped MCP discovery and invocation client backed by one {@link McpToolRuntime}. Each instance keeps its own per-turn discovery memory. */
export class McpToolClient {
  private readonly runtime: McpToolRuntime
  private readonly proxyServers: ReadonlySet<string> | undefined
  // Keys of discoveries that ended without a usable descriptor, in insertion order.
  private readonly endedDiscoveries = new Set<string>()

  constructor(runtime: McpToolRuntime, options: McpToolClientOptions = {}) {
    this.runtime = runtime
    this.proxyServers = options.proxyServers === undefined
      ? undefined
      : new Set(options.proxyServers)
  }

  private isProxyTarget(name: string): boolean {
    if (!this.proxyServers)
      return true

    const separatorIndex = name.indexOf('::')
    return separatorIndex > 0 && this.proxyServers.has(name.slice(0, separatorIndex))
  }

  private endDiscovery(key: string | undefined): void {
    if (!key)
      return

    this.endedDiscoveries.add(key)
    if (this.endedDiscoveries.size > MAX_ENDED_DISCOVERIES) {
      const oldest = this.endedDiscoveries.keys().next().value
      if (oldest !== undefined)
        this.endedDiscoveries.delete(oldest)
    }
  }

  /** Lists discoverable tools or fetches one exact descriptor, blocking same-turn repeats after an empty, unavailable, or failed lookup. */
  async discover(name?: string | null, options?: McpExecutionOptions): Promise<string> {
    if (name && !this.isProxyTarget(name))
      return formatDiscoveryError(`MCP tool is unavailable or disabled: ${name}`)

    const discoveryKey = options?.attribution?.turnId
      ? JSON.stringify([options.attribution.sessionId, options.attribution.turnId, name || null])
      : undefined
    if (discoveryKey && this.endedDiscoveries.has(discoveryKey)) {
      return formatDiscoveryError(name
        ? `MCP tool discovery for ${name} already ended for this assistant turn. Do not look up this tool again during this turn.`
        : 'MCP tool discovery already ended for this assistant turn. Do not list the MCP tool catalog again during this turn.')
    }

    try {
      const tools = (await this.runtime.listTools(name || undefined))
        .filter(tool => tool.exposure !== 'disabled')
        .filter(tool => this.isProxyTarget(tool.name))
      if (name) {
        const selected = tools.find(tool => tool.name === name)
        if (selected)
          return JSON.stringify([selected])

        this.endDiscovery(discoveryKey)
        return formatDiscoveryError(`MCP tool is unavailable or disabled: ${name}`)
      }
      if (tools.length === 0) {
        this.endDiscovery(discoveryKey)
        return 'No MCP tools are available. Do not retry discovery during this assistant turn.'
      }

      return JSON.stringify(tools)
    }
    catch (error) {
      this.endDiscovery(discoveryKey)
      return formatDiscoveryError(`MCP tool discovery failed: ${errorMessageFrom(error) ?? 'Unknown error.'}`)
    }
  }

  /** Invokes a tool, classifying pre-dispatch aborts as `failed_before_dispatch` and thrown transport errors as `outcome_unknown`. */
  async invoke(payload: McpCallToolPayload, options?: McpExecutionOptions): Promise<string | ToolResultPartContent[]> {
    if (options?.signal?.aborted)
      return formatCallError('failed_before_dispatch', options.signal.reason)

    try {
      return projectMcpToolResult(await this.runtime.callTool(payload, options))
    }
    catch (error) {
      // Cancellation can hide the reply after the Host sends the action.
      return formatCallError('outcome_unknown', error)
    }
  }

  /** Enforces `proxyServers` scope and JSON-object argument parsing before calling {@link invoke}. */
  async invokeProxy(name: string, argumentsJson: string, options?: McpExecutionOptions): Promise<string | ToolResultPartContent[]> {
    if (options?.signal?.aborted)
      return formatCallError('failed_before_dispatch', options.signal.reason)

    if (!this.isProxyTarget(name))
      return formatCallError('failed_before_dispatch', new Error(`MCP server is not available through secondary routing: ${name}`))

    let args: Record<string, unknown> = {}
    if (argumentsJson) {
      try {
        const parsed: unknown = JSON.parse(argumentsJson)
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
          return formatCallError('failed_before_dispatch', new Error('MCP tool arguments must be a JSON object.'))
        args = parsed as Record<string, unknown>
      }
      catch (error) {
        return formatCallError('failed_before_dispatch', error)
      }
    }

    return await this.invoke({ name, arguments: args }, options)
  }
}
