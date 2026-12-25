import { describe, expect, it } from 'vitest';

import { resultCharacterLimit } from '../constants/mcp-limits.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import { McpAccess } from '../enums/mcp-access.enum.js';
import type { IMcpToolCallResult } from '../interfaces/i-mcp-tool-call-result.js';
import type { IMcpToolDefinition } from '../interfaces/i-mcp-tool-definition.js';
import { McpResultFolderService } from './mcp-result-folder.service.js';
import { McpToolResultService } from './mcp-tool-result.service.js';

const tool: IMcpToolDefinition = {
  name: 'spec',
  title: 'stainlex spec',
  description: '',
  inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  commandPath: 'spec',
  forcedArguments: [],
};

/** A result folder that keeps what it is given in memory. */
class FakeResultFolderService extends McpResultFolderService {
  readonly texts: string[] = [];

  override write(text: string): string {
    this.texts.push(text);
    return `/private/file-${String(this.texts.length)}`;
  }
}

/** A framed command, and the texts that went to files. */
interface IFramedResult {
  readonly result: IMcpToolCallResult;
  readonly files: readonly string[];
}

/** Frames a finished command, and returns the result with what went to files. */
function frame(stdout: string, stderr: string): IFramedResult {
  const folder = new FakeResultFolderService();
  const service = new McpToolResultService(folder);
  const outcome = { exitCode: ExitCode.success, stdout, stderr };
  return { result: service.frameResult(tool, McpAccess.read, outcome), files: folder.texts };
}

/** How many characters a result puts in front of the agent as text. */
function countCharacters(result: IMcpToolCallResult): number {
  return result.content.reduce((sum, { text }) => sum + text.length, 0);
}

describe('McpToolResultService', () => {
  const long = 'x'.repeat(resultCharacterLimit + 1);
  const half = 'y'.repeat(resultCharacterLimit * 0.6);

  it('moves error output over the cap to a file, and keeps the document', () => {
    const { result, files } = frame('{"openapi":"3.1.0"}', long);

    expect(files).toEqual([long]);
    expect(result.content[0]?.text).toBe('{"openapi":"3.1.0"}');
    expect(result.structuredContent).toEqual({ openapi: '3.1.0' });
    expect(result.content[1]?.text).toBe(
      `The command's error output is ${String(long.length)} characters long, so it is in /private/file-1 while this server runs.`,
    );
  });

  it('counts the document and the error output together', () => {
    const { result, files } = frame(JSON.stringify({ text: half }), half);

    expect(files).toEqual([half]);
    expect(result.structuredContent).toEqual({ text: half });
    expect(countCharacters(result)).toBeLessThanOrEqual(resultCharacterLimit);
  });

  it('moves both when both are over the cap', () => {
    const { result, files } = frame(JSON.stringify({ text: long }), long);

    expect(files).toHaveLength(2);
    expect(result.structuredContent).toBeUndefined();
    expect(countCharacters(result)).toBeLessThan(2000);
  });

  it('leaves output within the cap as it is', () => {
    const { result, files } = frame('{}', half);

    expect(files).toEqual([]);
    expect(result.content.map(({ text }) => text)).toEqual(['{}', half]);
  });
});
