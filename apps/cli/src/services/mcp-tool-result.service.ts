import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pid } from 'node:process';

import { type IJsonObject, isJsonObject, type JsonValue } from '@stainlex/config';

import { resultCharacterLimit } from '../constants/mcp-limits.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import type { McpAccess } from '../enums/mcp-access.enum.js';
import type { McpToolInputInvalidException } from '../exceptions/mcp-tool-input-invalid.exception.js';
import type { ICommandLineResult } from '../interfaces/i-command-line-result.js';
import type { IMcpTextContent } from '../interfaces/i-mcp-text-content.js';
import type { IMcpToolCallResult } from '../interfaces/i-mcp-tool-call-result.js';
import type { IMcpToolDefinition } from '../interfaces/i-mcp-tool-definition.js';

/** Where a result's exit code is. */
const exitCodeKey = 'stainlex/exitCode';

/** The directory, under the system's temporary one, that holds the results too long to answer with. */
const spillDirectoryName = 'stainlex-mcp';

/**
 * Turns what a command line printed into a tool result (M11 design v2 §5.1, D215).
 */
export class McpToolResultService {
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
    const texts = [
      isTooLong ? this.describeSpill(stdout, document) : stdout,
      stderr,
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
    const keys =
      document === null ? '' : ` Its top-level keys are ${Object.keys(document).join(', ')}.`;
    return `The result is ${String(stdout.length)} characters long, so it is in ${this.writeSpill(stdout)}.${keys} Read the part you need, or make a narrower call, such as explain with one key.`;
  }

  /**
   * Writes a document to a file named by its content, unless it is there already.
   *
   * @returns the file's absolute path.
   * @remarks
   * Written beside its final name and renamed, so a file with a content's name always holds all of it.
   */
  private writeSpill(stdout: string): string {
    const directory = join(tmpdir(), spillDirectoryName);
    const file = join(directory, `${createHash('sha256').update(stdout).digest('hex')}.json`);
    if (!existsSync(file)) {
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      const partialFile = `${file}.${String(pid)}.partial`;
      writeFileSync(partialFile, stdout, { mode: 0o600 });
      renameSync(partialFile, file);
    }
    return file;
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
