import { statSync } from 'node:fs';
import { resolve } from 'node:path';

import { type Command, Option } from 'commander';

import { cliCommandGroups } from '../constants/cli-command-groups.constant.js';
import { defaultMcpToolsets } from '../constants/default-mcp-toolsets.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import { McpAccess } from '../enums/mcp-access.enum.js';
import { McpCwdInvalidException } from '../exceptions/mcp-cwd-invalid.exception.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IMcpCommandOptions } from '../interfaces/i-mcp-command-options.js';
import type { IMcpToolSession } from '../interfaces/i-mcp-tool-session.js';
import { CliCommandDocService } from './cli-command-doc.service.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import { McpToolCallService } from './mcp-tool-call.service.js';
import { McpToolCatalogueService } from './mcp-tool-catalogue.service.js';

/** How much of a transport error is printed. */
const transportErrorChars = 300;

/**
 * Adds `stainlex mcp` to the program: stainlex's own MCP server over stdio, whose tools are the commands registered
 * beside it (F47, M11 design v2 §2.4).
 *
 * @remarks
 * - The session ends when the client closes stdin: every live pipeline is killed and the process exits at once, with no
 *   grace window (D217).
 * - A crash ends the session: state after an uncaught fault cannot be trusted, so the client restarts the server
 *   (D210).
 * - While serving, only the transport writes stdout; a crash is reported on stderr.
 */
export class McpCommandService {
  private readonly cliCommandDocService = new CliCommandDocService();

  private readonly mcpToolCatalogueService = new McpToolCatalogueService();

  /**
   * @param diagnosticsReporterService - writes the crash report to stderr.
   */
  constructor(private readonly diagnosticsReporterService: DiagnosticsReporterService) {}

  /**
   * Adds the command.
   *
   * @param program - the program, whose every registered command is a candidate tool once the action runs.
   * @param commandRun - the run whose live pipelines a closed session kills.
   */
  register(program: Command, commandRun: ICommandRun): void {
    program
      .command('mcp')
      .summary('Serve the stainlex commands to a coding agent as MCP tools over stdio.')
      .description(
        "Serves the stainlex commands to a coding agent as MCP tools over stdin and stdout. The tools are the commands on this reference, with the same arguments and options. By default they are read-only and use no network. An agent's client starts it for you; you do not run it by hand.",
      )
      .option('--cwd <dir>', 'the directory every tool runs in (default: the launch directory)')
      .addOption(
        new Option(
          '--allow <level>',
          'what the tools may do: read changes nothing and stays offline, write also writes files, remote also uses the network',
        )
          .choices(Object.values(McpAccess))
          .default(McpAccess.read),
      )
      .option(
        '--toolsets <slugs>',
        'the command groups to serve, comma-separated, or all',
        defaultMcpToolsets.join(','),
      )
      .action(async (options: IMcpCommandOptions, command: Command) => {
        this.refuseGlobalFlags(program, command);
        await this.serve(this.createSession(program, commandRun, options));
      });
  }

  /**
   * Serves until the session ends; a crash meanwhile kills every live pipeline and exits `3`. The MCP SDK is loaded
   * here, so no other command loads it.
   */
  private async serve(session: IMcpToolSession): Promise<void> {
    const { access, commandRun, tools, toolsets } = session;
    const mcpToolCallService = new McpToolCallService(session);
    const { hostProcess, interruptSignal, stainlexCore } = commandRun;
    const crash = new AbortController();
    const onCrash = (error: unknown): void => {
      commandRun.killLiveCores();
      this.diagnosticsReporterService.reportError(error, false);
      mcpToolCallService.close();
      commandRun.exitCode = ExitCode.internal;
      hostProcess.exit(ExitCode.internal);
      crash.abort();
    };
    hostProcess.on('uncaughtException', onCrash);
    hostProcess.on('unhandledRejection', onCrash);
    try {
      const { McpServerService } = await import('./mcp-server.service.js');
      const mcpServerService = new McpServerService();
      await mcpServerService.serve({
        version: stainlexCore.version,
        instructions: mcpServerService.renderInstructions(toolsets, tools, access),
        tools,
        callTool: (name, input, context) => mcpToolCallService.call(name, input, context),
        onClosed: () => {
          commandRun.killLiveCores();
          mcpToolCallService.close();
          // At once: a call cut off here would carry on in this process, and could start another child.
          hostProcess.exit(ExitCode.success);
        },
        onError: (error) => this.reportTransportError(error),
        interruptSignal: AbortSignal.any([interruptSignal, crash.signal]),
      });
    } finally {
      mcpToolCallService.close();
      hostProcess.off('uncaughtException', onCrash);
      hostProcess.off('unhandledRejection', onCrash);
    }
  }

  /**
   * Says on stderr what the connection could not read or write, on one line: the SDK words a malformed message as a
   * long JSON list of every shape it is not.
   */
  private reportTransportError(error: Error): void {
    const message = error.message.replaceAll(/\s+/gu, ' ').slice(0, transportErrorChars);
    this.diagnosticsReporterService.writeErr(`mcp: ${message}\n`);
  }

  /**
   * Resolves the flags into the session: the directory, the enabled toolsets and the tools they serve.
   *
   * @throws McpCwdInvalidException when `--cwd` is not a directory.
   * @throws McpToolsetUnknownException when `--toolsets` names no toolset.
   */
  private createSession(
    program: Command,
    commandRun: ICommandRun,
    options: IMcpCommandOptions,
  ): IMcpToolSession {
    const startDirectory = resolve(commandRun.startDirectory, options.cwd ?? '.');
    this.assertDirectory(startDirectory);
    const slugs = options.toolsets.split(',').map((slug) => slug.trim());
    const toolsets = this.mcpToolCatalogueService.resolveToolsets(slugs, cliCommandGroups);
    const commands = this.cliCommandDocService.describeCommands(program);
    const globalOptions = this.cliCommandDocService.describeGlobalOptions(program);
    const { allow: access } = options;
    const tools = this.mcpToolCatalogueService.listTools(commands, globalOptions, access, toolsets);
    return { commandRun, startDirectory, commands, globalOptions, access, toolsets, tools };
  }

  /**
   * Refuses a global flag given to the server itself, which would change nothing: each tool call takes its own.
   *
   * @throws CommanderError, a usage error (exit `2`).
   */
  private refuseGlobalFlags(program: Command, command: Command): void {
    const refused = program.options.find(
      (option) => program.getOptionValue(option.attributeName()) !== option.defaultValue,
    );
    if (refused !== undefined) {
      command.error(
        `error: ${refused.long ?? refused.flags} does not apply to stainlex mcp; a tool call takes its own config, spec, failOn and verbose.`,
        { exitCode: ExitCode.usage, code: 'stainlex.mcpGlobalFlag' },
      );
    }
  }

  /**
   * Checks the directory every tool runs in.
   *
   * @throws McpCwdInvalidException when it is missing or not a directory.
   */
  private assertDirectory(directory: string): void {
    if (statSync(directory, { throwIfNoEntry: false })?.isDirectory() !== true) {
      throw new McpCwdInvalidException(directory);
    }
  }
}
