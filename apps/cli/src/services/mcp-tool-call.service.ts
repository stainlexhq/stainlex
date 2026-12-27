import { Ajv, type DefinedError } from 'ajv';

import { cliCommandGroups } from '../constants/cli-command-groups.constant.js';
import { heartbeatIntervalMs } from '../constants/mcp-limits.constant.js';
import { McpAccess } from '../enums/mcp-access.enum.js';
import { McpToolInputInvalidException } from '../exceptions/mcp-tool-input-invalid.exception.js';
import { McpToolNotServedException } from '../exceptions/mcp-tool-not-served.exception.js';
import type { ICliCommandGroup } from '../interfaces/i-cli-command-group.js';
import type { IMcpCallContext } from '../interfaces/i-mcp-call-context.js';
import type { IMcpToolCallResult } from '../interfaces/i-mcp-tool-call-result.js';
import type { IMcpToolDefinition } from '../interfaces/i-mcp-tool-definition.js';
import type { IMcpToolInput } from '../interfaces/i-mcp-tool-input.js';
import type { IMcpToolSession } from '../interfaces/i-mcp-tool-session.js';
import { McpResultFolderService } from './mcp-result-folder.service.js';
import { McpToolCatalogueService } from './mcp-tool-catalogue.service.js';
import { McpToolResultService } from './mcp-tool-result.service.js';

/** The access levels from the narrowest to the widest. */
const accessLevels: readonly McpAccess[] = Object.values(McpAccess);

/**
 * Runs the tool calls of one `stainlex mcp` session, one at a time (M11 design v2 §2.2, §5.1, D215, D217).
 *
 * @remarks
 * - One instance per session: its queue is the session's, whichever protocol revision the client opened with.
 * - A call runs the real command line in a fresh pipeline, so nothing carries over from one call to the next.
 * - Refusals name the flag to restart the server with, because the agent cannot widen its own access.
 */
export class McpToolCallService {
  private readonly ajv = new Ajv();

  private readonly mcpToolCatalogueService = new McpToolCatalogueService();

  private readonly mcpResultFolderService = new McpResultFolderService();

  private readonly mcpToolResultService = new McpToolResultService(this.mcpResultFolderService);

  /** Settles, and never rejects, once every call received so far has ended. */
  private lastCall: Promise<void> = Promise.resolve();

  /**
   * @param session - the registry, the access and the tools of the session.
   */
  constructor(private readonly session: IMcpToolSession) {}

  /**
   * Runs one tool call after every call received before it.
   *
   * @param name - the tool.
   * @param input - what the client sent, not checked yet.
   * @param context - the cancel signal and the progress channel.
   * @returns the command's result; an input the schema refuses is an error result, and runs nothing.
   * @throws McpToolNotServedException when the session does not list the tool.
   */
  async call(name: string, input: unknown, context: IMcpCallContext): Promise<IMcpToolCallResult> {
    const tool = this.session.tools.find((candidate) => candidate.name === name);
    if (tool === undefined) {
      throw new McpToolNotServedException(name, this.findServingFlags(name));
    }
    const validate = this.ajv.compile<IMcpToolInput>(tool.inputSchema);
    if (!validate(input)) {
      // Ajv types its errors loosely; `DefinedError` is its own type for the errors of its built-in keywords.
      const [error] = (validate.errors ?? []) as DefinedError[];
      return this.mcpToolResultService.frameInvalidInput(
        new McpToolInputInvalidException(name, this.describeInputError(tool, error)),
      );
    }
    return this.enqueue(context, () => this.run(tool, input, context.cancelSignal));
  }

  /**
   * Ends the session: removes the folder of its long results. It never throws, and a second call does nothing.
   */
  close(): void {
    this.mcpResultFolderService.close();
  }

  /**
   * Starts a call once the one before it has ended, sending its heartbeat meanwhile and while it runs.
   */
  private async enqueue(
    context: IMcpCallContext,
    run: () => Promise<IMcpToolCallResult>,
  ): Promise<IMcpToolCallResult> {
    let state = 'queued';
    let sentCount = 0;
    const heartbeat = setInterval(() => {
      sentCount += 1;
      context.progress?.(sentCount, state);
    }, heartbeatIntervalMs);
    const call = this.lastCall.then(() => {
      state = 'running';
      return run();
    });
    this.lastCall = call.then(
      () => undefined,
      () => undefined,
    );
    try {
      return await call;
    } finally {
      clearInterval(heartbeat);
    }
  }

  /**
   * Runs the tool's command line. One already cancelled ends at once, creating no pipeline.
   */
  private async run(
    tool: IMcpToolDefinition,
    input: IMcpToolInput,
    cancelSignal: AbortSignal,
  ): Promise<IMcpToolCallResult> {
    const { access, commandRun, commands, globalOptions, startDirectory } = this.session;
    const command = commands.find((candidate) => candidate.path === tool.commandPath);
    if (command === undefined) {
      throw new Error(`The tool ${tool.name} runs ${tool.commandPath}, which is not registered.`);
    }
    const result = await commandRun.runCommandLine({
      arguments: this.mcpToolCatalogueService.toArguments(tool, command, globalOptions, input),
      startDirectory,
      cancelSignal,
    });
    return this.mcpToolResultService.frameResult(tool, access, result);
  }

  /**
   * What is wrong with an input, and what to send instead.
   */
  private describeInputError(tool: IMcpToolDefinition, error: DefinedError | undefined): string {
    if (error?.keyword === 'additionalProperties') {
      return this.describeUnknownField(tool, error.params.additionalProperty);
    }
    if (error === undefined) {
      return 'the input is invalid.';
    }
    const field = error.instancePath.slice(1).replaceAll('/', '.');
    const problem = `${field} ${error.message ?? 'is invalid'}`.trim();
    return error.keyword === 'enum'
      ? `${problem}: ${error.params.allowedValues.map(String).join(', ')}.`
      : `${problem}.`;
  }

  /**
   * Why the tool refuses a field: a wider access level serves it, or nothing does.
   */
  private describeUnknownField(tool: IMcpToolDefinition, field: string): string {
    const { access, toolsets } = this.session;
    const servingLevel = accessLevels.find((level) => {
      const served = this.listTools(level, toolsets).find(({ name }) => name === tool.name);
      return served !== undefined && Object.hasOwn(served.inputSchema.properties, field);
    });
    return servingLevel === undefined
      ? `${tool.name} has no input named ${field}; its inputs are ${Object.keys(tool.inputSchema.properties).join(', ')}.`
      : `${tool.name} does not take ${field} at --allow ${access}; restart the server with --allow ${servingLevel}.`;
  }

  /**
   * The flags that would serve a tool this session does not list, or `null` when none would.
   */
  private findServingFlags(name: string): string | null {
    const { access, toolsets } = this.session;
    const isListedAt = (level: McpAccess): boolean =>
      this.listTools(level, cliCommandGroups).some((tool) => tool.name === name);
    const servingLevel = accessLevels.find(isListedAt);
    if (servingLevel === undefined) {
      return null;
    }
    const isServedBy = (toolset: ICliCommandGroup): boolean =>
      this.listTools(servingLevel, [toolset]).some((tool) => tool.name === name);
    const slugs = cliCommandGroups
      .filter((group) => toolsets.includes(group) || isServedBy(group))
      .map((group) => this.mcpToolCatalogueService.toToolsetSlug(group));
    return [
      ...(isListedAt(access) ? [] : [`--allow ${servingLevel}`]),
      ...(toolsets.some(isServedBy) ? [] : [`--toolsets ${slugs.join(',')}`]),
    ].join(' ');
  }

  /**
   * The tools an access level and some toolsets would serve.
   */
  private listTools(
    access: McpAccess,
    toolsets: readonly ICliCommandGroup[],
  ): readonly IMcpToolDefinition[] {
    const { commands, globalOptions } = this.session;
    return this.mcpToolCatalogueService.listTools(commands, globalOptions, access, toolsets);
  }
}
