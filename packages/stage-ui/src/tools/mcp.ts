import type { ExecutableTool, JSONSchema7, Tool, ToolResultPartContent } from '@xsai/text'

import type { McpToolDescriptor } from '../types/mcp'
import type { McpCallToolResult, McpExecutionOptions, McpToolRuntime } from './mcp-client'

import { errorMessageFrom } from '@moeru/std'
import { tool } from '@xsai/text'
import { z } from 'zod'

import { McpToolClient } from './mcp-client'

export type {
  McpCallToolPayload,
  McpCallToolResult,
  McpDiscoveryResult,
  McpDispatchOutcome,
  McpExecutionOptions,
  McpToolDescriptor,
  McpToolRuntime,
} from './mcp-client'

/**
 * Controls whether the generic MCP router is put in the model's default tool
 * catalog. Direct descriptors are independent from this setting.
 *
 * - `none`: do not register the generic list/call proxies.
 * - `explicit`: register them for Host-selected requests only.
 * - `active`: register them as ordinary model tools.
 */
export type McpProxyExposure = 'none' | 'explicit' | 'active'

/** Host-owned registration options for the shared MCP tool set. */
export interface McpToolRegistration {
  servers?: readonly string[]
  direct?: readonly McpToolDescriptor[]
  /** Limits secondary routing to the server names selected by the Host. */
  proxyServers?: readonly string[]
  /** @default 'none' */
  proxy?: McpProxyExposure
}

/** Tool metadata consumed by the shared LLM tool store. */
export interface McpRuntimeTool extends ExecutableTool {
  defaultActive?: boolean
  requiresExplicitSelection?: boolean
}

/** The proxy tool that calls an MCP tool. Each call names the MCP tool in its `name` argument, as `server::tool`. */
export const MCP_CALL_TOOL_NAME = 'builtIn_mcpCallTool'
export const MCP_LIST_TOOL_NAME = 'builtIn_mcpListTools'

/** Limits memory per tool set in a long-lived session. The oldest outcome leaves first. */
const MAX_ENDED_DISCOVERIES = 256

function formatDiscoveryError(text: string): string {
  return JSON.stringify({
    isError: true,
    content: [{ type: 'text', text }],
  })
}

/** Keeps `isError`, `structuredContent`, and `dispatchOutcome` readable to the model alongside image parts. */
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

function rejectedProxyCall(error: unknown): string | ToolResultPartContent[] {
  return projectMcpToolResult({
    dispatchOutcome: 'failed_before_dispatch',
    isError: true,
    content: [{ type: 'text', text: errorMessageFrom(error) ?? 'Unknown error.' }],
  })
}

function namespacedDirectToolName(serverName: string, toolName: string) {
  const name = `mcp__${serverName}__${toolName}`.replace(/[^\w-]/g, '_')
  if (name.length <= 64)
    return name

  let hash = 2166136261
  for (const character of `${serverName}::${toolName}`)
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619)
  const suffix = `_${(hash >>> 0).toString(36)}`
  return `${name.slice(0, 64 - suffix.length)}${suffix}`
}

/** Shared execution contract for Chat, background recipes, and Agent runs. */
export const MCP_AGENT_EXECUTION_PROMPT = [
  'When the user asks you to operate an application, game, browser, or desktop, act as an Agent.',
  'Use the available MCP tools to inspect the current state and perform the task.',
  'For games and GUI tasks, keep an observe, act, verify loop until the requested goal is complete or a concrete blocker remains.',
  'computer_act reports input delivery only.',
  'Pass execution.executionId from computer_act to computer_verify to look up the action in the session trace.',
  'computer_verify checks the foreground application, the window title, or PNG markers in a new capture. businessVerification.status stays unknown for these checks. Read windowState for the result.',
  'If an action needs a fresh screenshot, use computer_observe to receive the current pixels.',
  'An execution id is record_found only when this session trace contains it. That link does not prove that the new observation is the post-state of that action.',
  'The Agent runtime compacts conversation context. The bundled Computer Use path provides AUV desktop observation and input plus Terminal process control.',
  'Use stable computer_* and terminal_exec tools first. External MCP tools are Host-selected and can be injected on demand.',
  'Do not invent proxy calls when they are absent from the current catalog.',
  'Treat earlier assistant claims about capabilities as unverified. Read the current tool catalog and runtime capabilities before deciding what you can do.',
  'For a game task, check the Computer Use capabilities and take a small observable action before exploring mod frameworks or switching to a strategy-only reply.',
  'Treat capability lists as scoped facts. A supported-app list names apps accepted by desktop open and focus tools. It does not prove that an app is absent or cannot be launched.',
  'If a requested app is missing from that list, do not retry desktop open with guessed names. Inspect running processes and known install paths with available Terminal or process tools.',
  'Use paths from the user and prior observations before default install paths. If those paths fail, inspect registered app paths, Start Menu shortcuts, and known library roots before concluding that the app is missing.',
  'Use Terminal for bounded process, install-path, and file discovery after a desktop capability or action blocker. Never use it to emulate mouse or keyboard input or bypass Host approval.',
  'When the desktop executor reports dry-run, treat screenshots and window lists as non-live unless the result proves otherwise. Continue with non-GUI discovery and approved launch steps.',
  'Complete safe, authorized steps and verify their effects before you report a blocker for later gameplay.',
  'Do not claim that a requested app is unavailable or a game cannot be played based only on a supported-app list.',
  'Do not answer that you cannot act because this is a chat when a suitable tool is available.',
  'Work in small steps. Read each result before the next action.',
  'If an action requires Host approval, wait for the approval result and continue the same task after settlement.',
  'Apply these rules in Chat, background recipes, and Agent runs.',
  'Verify the requested outcome with an observation or a task-specific check before you report success.',
  'Do not repeat an action after a lost or unclear result. Inspect the current state first.',
  'If the required tool or permission is unavailable, report the concrete blocker after you inspect available tools.',
].join('\n')

/**
 * Creates MCP proxy tools backed by a runtime-provided transport.
 *
 * Discovery returns descriptors, an explicit empty-catalog message, or an MCP
 * error result. Runtime owners register these tools in the shared LLM tool store.
 * After an empty, unavailable, or failed result, the same discovery does not reach
 * the runtime again in that assistant turn. Each tool set keeps its own outcomes.
 * The host can supply connected server names and direct descriptors at registration.
 * The host can limit generic routing to external servers with `proxyServers`.
 * Live discovery supplies current schemas and never grants execution authority.
 * Generic list/call proxies are disabled by default. A Host that needs the
 * secondary route must opt into `proxy: 'explicit'` (Host-selected calls) or
 * `proxy: 'active'` (an intentionally model-visible route).
 */
export async function createMcpTools(runtime: McpToolRuntime, registration: McpToolRegistration = {}): Promise<McpRuntimeTool[]> {
  const index = registration.servers?.length
    ? ` Servers at registration: ${JSON.stringify(registration.servers)}. Discovery returns the live catalog.`
    : ''
  const client = new McpToolClient(runtime)
  const proxyServers = registration.proxyServers === undefined
    ? undefined
    : new Set(registration.proxyServers)
  const isProxyTarget = (name: string) => {
    if (!proxyServers)
      return true

    const separatorIndex = name.indexOf('::')
    return separatorIndex > 0 && proxyServers.has(name.slice(0, separatorIndex))
  }

  // Keys of discoveries that ended without a usable descriptor, in insertion order.
  const endedDiscoveries = new Set<string>()
  const endDiscovery = (key: string | undefined) => {
    if (!key)
      return

    endedDiscoveries.add(key)
    if (endedDiscoveries.size > MAX_ENDED_DISCOVERIES) {
      const oldest = endedDiscoveries.keys().next().value
      if (oldest !== undefined)
        endedDiscoveries.delete(oldest)
    }
  }

  const proxies: McpRuntimeTool[] = registration.proxy && registration.proxy !== 'none'
    ? [
        tool({
          name: MCP_LIST_TOOL_NAME,
          description: `List tools from connected MCP servers. Call this when the current direct tool catalog is insufficient. Use Computer Use tools for games, browsers, and GUI tasks. Use Terminal for processes, CLI, and files. Do not call Terminal as a preflight. Never inject keyboard or mouse input through Shell to bypass Host authorization.${index}`,
          strict: true,
          execute: async ({ name }, options?: McpExecutionOptions) => {
            if (name && !isProxyTarget(name))
              return formatDiscoveryError(`MCP tool is unavailable or disabled: ${name}`)

            const discoveryKey = options?.attribution?.turnId
              ? JSON.stringify([options.attribution.sessionId, options.attribution.turnId, name || null])
              : undefined
            if (discoveryKey && endedDiscoveries.has(discoveryKey)) {
              return formatDiscoveryError(name
                ? `MCP tool discovery for ${name} already ended for this assistant turn. Do not look up this tool again during this turn.`
                : 'MCP tool discovery already ended for this assistant turn. Do not list the MCP tool catalog again during this turn.')
            }

            const discovery = await client.discover(name || undefined)
            if (!discovery.ok) {
              endDiscovery(discoveryKey)
              if (discovery.reason === 'unavailable')
                return formatDiscoveryError(`MCP tool is unavailable or disabled: ${discovery.name}`)
              if (discovery.reason === 'empty')
                return 'No MCP tools are available. Do not retry discovery during this assistant turn.'
              return formatDiscoveryError(`MCP tool discovery failed: ${discovery.message}`)
            }

            const tools = discovery.tools.filter(descriptor => isProxyTarget(descriptor.name))
            if (tools.length === 0) {
              endDiscovery(discoveryKey)
              if (name)
                return formatDiscoveryError(`MCP tool is unavailable or disabled: ${name}`)
              return 'No MCP tools are available. Do not retry discovery during this assistant turn.'
            }

            return JSON.stringify(tools)
          },
          inputSchema: z.object({ name: z.string().nullish().describe('Exact server::tool name for one current schema. Use null for the current catalog.') }).strict(),
        }),
        tool({
          name: MCP_CALL_TOOL_NAME,
          description: 'Call an MCP tool by name. Use builtIn_mcpListTools first to get available tool names.',
          strict: true,
          execute: async ({ name, arguments: argumentsJson }, options?: McpExecutionOptions) => {
            if (options?.signal?.aborted)
              return projectMcpToolResult(await client.invoke({ name, arguments: {} }, options))
            if (!isProxyTarget(name))
              return rejectedProxyCall(new Error(`MCP server is not available through secondary routing: ${name}`))

            let args: Record<string, unknown> = {}
            if (argumentsJson) {
              try {
                const parsed: unknown = JSON.parse(argumentsJson)
                if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
                  return rejectedProxyCall(new Error('MCP tool arguments must be a JSON object.'))
                args = parsed as Record<string, unknown>
              }
              catch (error) {
                return rejectedProxyCall(error)
              }
            }

            return projectMcpToolResult(await client.invoke({ name, arguments: args }, options))
          },
          // NOTICE:
          // OpenAI rejects the schemas that z.unknown() and z.record() produce here.
          // They omit `type` or include `propertyNames`, so arguments use a JSON string.
          // Source/context: @xsai/text schema conversion and ./mcp.test.ts.
          // Removal condition: The schema conversion produces an object schema that OpenAI accepts.
          inputSchema: z.object({
            name: z.string().describe('Tool name in "<serverName>::<toolName>" format'),
            arguments: z.string().describe('JSON object of tool arguments, for example {"query":"hello","limit":10}'),
          }).strict(),
        }),
      ].map((proxy) => {
        if (registration.proxy !== 'explicit')
          return proxy
        return { ...proxy, defaultActive: false, requiresExplicitSelection: true }
      })
    : []

  const directDescriptors = (registration.direct ?? []).filter(descriptor => descriptor.exposure === 'direct')
  const directNameCounts = new Map<string, number>()
  for (const descriptor of directDescriptors)
    directNameCounts.set(descriptor.toolName, (directNameCounts.get(descriptor.toolName) ?? 0) + 1)

  const directNames = new Map<McpToolDescriptor, string>()
  const usedDirectNames = new Set<string>()
  for (const descriptor of directDescriptors) {
    const baseName = directNameCounts.get(descriptor.toolName) === 1 && /^[\w-]{1,64}$/.test(descriptor.toolName)
      ? descriptor.toolName
      : namespacedDirectToolName(descriptor.serverName, descriptor.toolName)
    let directName = baseName
    let suffixIndex = 2
    while (usedDirectNames.has(directName)) {
      const suffix = `_${suffixIndex++}`
      directName = `${baseName.slice(0, 64 - suffix.length)}${suffix}`
    }
    usedDirectNames.add(directName)
    directNames.set(descriptor, directName)
  }

  const directTools = directDescriptors.map(descriptor => tool({
    // Keep short names when unique. Use a provider-safe server-qualified name for collisions.
    name: directNames.get(descriptor)!,
    description: descriptor.description ?? `Call ${descriptor.name} through the Host.`,
    // MCP schemas arrive as raw JSON Schema. Pass the schema as it is.
    inputSchema: descriptor.inputSchema as JSONSchema7,
    // MCP schemas retain their optional fields. Strict conversion can make them
    // required and nullable, although the server rejects null instead of omission.
    strict: false,
    execute: async (arguments_, options?: McpExecutionOptions) =>
      projectMcpToolResult(await client.invoke({ name: descriptor.name, arguments: arguments_ as Record<string, unknown> }, options)),
  }))

  return [
    ...proxies,
    ...directTools,
  ]
}

/**
 * Omits MCP proxy tools from the default tool set because shared code has no MCP transport.
 *
 * Supported runtimes register {@link createMcpTools} results through `useLlmToolsStore`.
 */
export async function mcp(): Promise<Tool[]> {
  return []
}
