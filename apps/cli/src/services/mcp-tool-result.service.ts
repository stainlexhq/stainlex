import { type IJsonObject, isJsonObject, type JsonValue } from '@stainlex/config';

import { resultCharacterLimit } from '../constants/mcp-limits.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import type { McpAccess } from '../enums/mcp-access.enum.js';
import type { McpToolInputInvalidException } from '../exceptions/mcp-tool-input-invalid.exception.js';
import type { ICommandLineResult } from '../interfaces/i-command-line-result.js';
import type { IMcpTextContent } from '../interfaces/i-mcp-text-content.js';
import type { IMcpToolCallResult } from '../interfaces/i-mcp-tool-call-result.js';
import type { IMcpToolDefinition } from '../interfaces/i-mcp-tool-definition.js';
import type { McpResultFolderService } from './mcp-result-folder.service.js';

/** Where a result's exit code is. */
const exitCodeKey = 'stainlex/exitCode';

/** What a result says once the session's files are gone; no client is left to read it. */
const sessionEndedText = 'The session has ended.';

/**
 * Turns what a command line printed into a tool result (M11 design v2 §5.1, D215).
 */
export class McpToolResultService {
  /**
   * @param mcpResultFolderService - keeps the results too long to answer with.
   */
  constructor(private readonly mcpResultFolderService: McpResultFolderService) {}

  /**
   * Frames a finished command line.
   *
   * @param tool - the tool called.
   * @param access - the session's `--allow` level, for the hint about a forced `--offline`.
   * @param result - the exit code and what the command printed.
   * @returns the document as text and as an object, or the file that holds it; an error whenever the exit code is not `0`.
   */
  frameResult(
    tool: IMcpToolDefinition,
    access: McpAccess,
    result: ICommandLineResult,
  ): IMcpToolCallResult {
    const { exitCode, stdout, stderr } = result;
    const isError = exitCode !== ExitCode.success;
    const document = this.parseDocument(stdout);
    const isTooLong = stdout.length > resultCharacterLimit;
    const shownDocument = isTooLong ? this.describeSpill(stdout, document) : stdout;
    const isErrorOutputTooLong = shownDocument.length + stderr.length > resultCharacterLimit;
    const texts = [
      shownDocument,
      isErrorOutputTooLong ? this.describeErrorOutputSpill(stderr) : stderr,
      isError ? this.describeForcedArguments(tool, access) : '',
    ];
    return {
      content: texts.filter((text) => text !== '').map((text) => this.toTextContent(text)),
      ...(document === null || isTooLong ? {} : { structuredContent: document }),
      isError,
      _meta: { [exitCodeKey]: exitCode },
    };
  }

  /**
   * Frames an input the tool's schema refuses, as the usage error the CLI would give.
   */
  frameInvalidInput(error: McpToolInputInvalidException): IMcpToolCallResult {
    return {
      content: [this.toTextContent(`error: ${error.message} (${error.code})`)],
      isError: true,
      _meta: { [exitCodeKey]: error.exitCode },
    };
  }

  private toTextContent(text: string): IMcpTextContent {
    return { type: 'text', text };
  }

  /**
   * The one JSON object a command printed, or `null` when it printed anything else.
   */
  private parseDocument(stdout: string): IJsonObject | null {
    try {
      const parsed = JSON.parse(stdout) as JsonValue;
      return isJsonObject(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  /**
   * Writes a long document to its file and says where it is and what it holds.
   */
  private describeSpill(stdout: string, document: IJsonObject | null): string {
    const file = this.mcpResultFolderService.write(stdout);
    if (file === null) {
      return sessionEndedText;
    }
    const keys =
      document === null ? '' : ` Its top-level keys are ${Object.keys(document).join(', ')}.`;
    return `The result is ${String(stdout.length)} characters long, so it is in ${file} while this server runs.${keys} Read the part you need, or make a narrower call, such as explain with one key.`;
  }

  /**
   * Writes error output that does not fit beside the document to its file and says where it is.
   */
  private describeErrorOutputSpill(stderr: string): string {
    const file = this.mcpResultFolderService.write(stderr, 'txt');
    return file === null
      ? sessionEndedText
      : `The command's error output is ${String(stderr.length)} characters long, so it is in ${file} while this server runs.`;
  }

  /**
   * What a failed call should know about the flags the server forced on it (D212); empty when it forced none.
   */
  private describeForcedArguments(tool: IMcpToolDefinition, access: McpAccess): string {
    return tool.forcedArguments.length === 0
      ? ''
      : `This call ran with ${tool.forcedArguments.join(' ')}, because the server runs at --allow ${access}. If it failed for want of a toolchain, restart the server with --allow remote, or run stainlex ${tool.commandPath} once yourself.`;
  }
}
