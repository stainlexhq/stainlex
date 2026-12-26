import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
  SetLevelRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import type { Logger } from 'pino';

import { ApiClientSource } from './api-client';
import { requestLimitSeconds, runLimitSeconds } from './code-limits';
import { CodeRunPlaces, type TakePlace } from './code-run-places';
import { createCodeTool } from './code-tool';
import { createDocsSearchTool } from './docs-search-tool';
import { endpointLimits } from './endpoint-limits';
import {
  describeNoMatch,
  describeUnmatchedFilters,
  type EndpointTool,
  filterTools,
  type ToolFilter,
} from './endpoint-tools';
import { createEndpointTools, loadEndpointTools, selectRunnableTools } from './endpoint-tools-handler';
import { HttpRefusal } from './http-refusal';
import { readInstructions } from './instructions';
import type { McpTool } from './mcp-tool';
import { configuredPermissions, mcpMethods } from './methods';
import {
  createCallPolicy,
  describeSharedRequests,
  describeUncallableMethods,
  describeUnmatchedPatterns,
  mergePermissions,
  narrowPolicy,
  type CallPolicy,
  type MethodPermissions,
} from './methods-resolver';
import type { ServerOptions, ToolKind } from './options';
import { apiName, configuredInstructions, generatedTools } from './server-settings';
import type { TokenWatch } from './token-watch';

/** The version of this package. It is read at start, because a release changes it after the server was generated. */
const { version } = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as {
  version: string;
};

/** What one HTTP request may use of what the server offers, and what its caller gave. */
export interface RequestScope {
  tools: readonly ToolKind[];
  /** Which endpoint tools it asks for, of those the server offers. */
  toolFilters: readonly ToolFilter[];
  /** What the caller limits itself to, if it does. */
  permissions: MethodPermissions | undefined;
  /** The options of the API client that the caller gave, by name. */
  callerOptions: ReadonlyMap<string, string>;
  /** Tells the caller from others. */
  caller: string;
  /** Told how the API answers, when the caller sent a token of its own. */
  tokenWatch: TokenWatch | undefined;
}

/** Creates the server of one connection, or of one HTTP request within its scope. */
export type CreateServer = (scope?: RequestScope) => Promise<Server>;

/**
 * Loads what every connection shares, such as the documentation, and gives the function that creates the server of one
 * connection.
 *
 * @throws Error when the options leave no tool to offer.
 */
export async function prepareServer(options: ServerOptions, logger: Logger): Promise<CreateServer> {
  // The options can take away a tool the server was generated with, and never add one.
  const offeredTools: readonly ToolKind[] = [...generatedTools, 'endpoints'];
  const toolKinds = offeredTools.filter((kind) => options.tools.includes(kind));
  if (toolKinds.length === 0) {
    throw new Error(
      `There is no tool to offer: this server has ${generatedTools.join(' and ') || 'none'}, and --tools, --no-tools or a filter leaves that out. Change those options.`,
    );
  }
  const permissions = mergePermissions(configuredPermissions, options.permissions);
  const policy = createCallPolicy(mcpMethods, permissions);
  if (toolKinds.includes('code') || toolKinds.includes('endpoints')) {
    for (const notice of [
      ...describeUnmatchedPatterns(mcpMethods, permissions),
      ...describeSharedRequests(mcpMethods, permissions),
      ...describeUncallableMethods(policy),
    ]) {
      logger.warn(notice);
    }
  }
  const endpointTools =
    toolKinds.includes('endpoints') ?
      selectRunnableTools(await chooseEndpointTools(options.toolFilters, logger), policy)
    : [];
  if (endpointTools.length === 0 && toolKinds.every((kind) => kind === 'endpoints')) {
    throw new Error(
      'There is no tool to offer: the permissions of this server let no method be called. Change --code-allowed-methods, --code-blocked-methods or --code-allow-http-gets.',
    );
  }
  const docsSearchTool = toolKinds.includes('docs') ? await createDocsSearchTool(options.docsDir) : undefined;

  const { customInstructionsPath } = options;
  const describe = (
    kinds: readonly ToolKind[],
    { allowedMethods }: CallPolicy,
    hasEndpointTools: boolean,
  ): Promise<string> =>
    readInstructions({
      apiName,
      toolKinds: kinds.filter((kind) => kind !== 'endpoints'),
      hasEndpointTools,
      canCallMethods: allowedMethods.length > 0,
      requestLimitSeconds,
      runLimitSeconds,
      configuredInstructions,
      customInstructionsPath,
    });
  const instructions = await describe(toolKinds, policy, endpointTools.length > 0);

  // One for the whole process, however many connections it has.
  const places = new CodeRunPlaces(options.maxCodeRuns);
  const endpointPlaces = new CodeRunPlaces(options.maxCodeRuns * endpointLimits.callsPerCodeRun);
  return async (scope) => {
    const clientSource = new ApiClientSource(
      logger,
      options.isDebug,
      scope?.callerOptions,
      scope?.tokenWatch,
    );
    const takePlace: TakePlace = (signal) => places.take(scope?.caller, signal);
    const takeEndpointPlace: TakePlace = (signal) => endpointPlaces.take(scope?.caller, signal);
    const kinds = scope === undefined ? toolKinds : toolKinds.filter((kind) => scope.tools.includes(kind));
    const ownPolicy =
      scope?.permissions === undefined ? policy : narrowPolicy(policy, mcpMethods, scope.permissions);
    const ownEndpointTools = kinds.includes('endpoints') ? narrowTools(endpointTools, scope, ownPolicy) : [];
    // A file of instructions is read once, at the start, and says the same to everyone.
    const isShared = scope === undefined || customInstructionsPath !== undefined;
    return createServer(
      [
        ...(kinds.includes('code') ? [createCodeTool(ownPolicy, clientSource, takePlace)] : []),
        ...(docsSearchTool !== undefined && kinds.includes('docs') ? [docsSearchTool] : []),
        ...createEndpointTools(ownEndpointTools, ownPolicy, clientSource, takeEndpointPlace),
      ],
      clientSource,
      isShared ? instructions : await describe(kinds, ownPolicy, ownEndpointTools.length > 0),
    );
  };
}

/**
 * Loads the tools of the API's methods and keeps those the options ask for.
 *
 * @throws Error when the filters leave none.
 */
async function chooseEndpointTools(
  filters: readonly ToolFilter[],
  logger: Logger,
): Promise<readonly EndpointTool[]> {
  const tools = await loadEndpointTools();
  for (const notice of describeUnmatchedFilters(tools, filters)) {
    logger.warn(notice);
  }
  const chosen = filterTools(tools, filters);
  if (chosen.length === 0 && filters.length > 0) {
    throw new Error(describeNoMatch(filters));
  }
  return chosen;
}

/** Keeps the endpoint tools that one HTTP request asks for and may call. */
function narrowTools(
  tools: readonly EndpointTool[],
  scope: RequestScope | undefined,
  policy: CallPolicy,
): readonly EndpointTool[] {
  if (scope === undefined) {
    return tools;
  }
  const chosen = filterTools(tools, scope.toolFilters);
  if (chosen.length === 0 && scope.toolFilters.length > 0) {
    throw new HttpRefusal(400, describeNoMatch(scope.toolFilters));
  }
  return scope.permissions === undefined ? chosen : selectRunnableTools(chosen, policy);
}

/**
 * Creates an MCP server that offers the given tools. It answers nothing until it is connected to a transport.
 *
 * It uses the MCP SDK's `Server` rather than the simpler `McpServer`, which reports an unknown tool as a tool
 * result instead of the protocol error the MCP specification asks for.
 */
function createServer(
  tools: readonly McpTool[],
  clientSource: ApiClientSource,
  instructions: string,
): Server {
  const server = new Server(
    { name: 'stainlex-mcp-server', version },
    { capabilities: { logging: {}, tools: {} }, instructions },
  );

  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: tools.map(({ definition }) => definition),
  }));

  server.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
    const tool = tools.find(({ definition }) => definition.name === params.name);
    if (tool === undefined) {
      // A wrong tool name is the client's mistake, so it fails the request. A tool that cannot do its work
      // returns a result with `isError` instead, which the model can read and react to.
      throw new McpError(ErrorCode.InvalidParams, `Unknown tool: ${params.name}`);
    }
    const result = await tool.call(params.arguments ?? {}, signal);
    return clientSource.tokenWatch?.finish(result) ?? result;
  });

  server.setRequestHandler(SetLevelRequestSchema, ({ params }) => {
    clientSource.setLogLevel(params.level);
    return {};
  });

  return server;
}
