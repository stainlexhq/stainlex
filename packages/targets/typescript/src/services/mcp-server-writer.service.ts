import type { ISdkModel } from '@stainlex/sdk-model';
import type {
  IFormatter,
  IOutputFile,
  ITargetWarning,
  ITargetWriterContext,
} from '@stainlex/writer-kit';

import { MissingSdkJsonException } from '../exceptions/missing-sdk-json.exception.js';
import type { IMcpServerFileBuilder } from '../interfaces/i-mcp-server-file-builder.js';
import type { IMcpWarningSource } from '../interfaces/i-mcp-warning-source.js';
import type { FileHeaderService } from './file-header.service.js';

/** The TypeScript files, which carry the header and are formatted; any other file ships as built. */
const typeScriptFilePattern = /\.c?ts$/;

/** The interpreter line of an executable source file, which must stay its first line. */
const shebangPattern = /^#!.*\n+/;

/**
 * Writes the files the generated MCP server adds to the SDK: its package, `packages/mcp-server/**`, and what
 * must sit at the root, such as its Docker files (F31, D190).
 *
 * @remarks
 * The files come from the builders it is given; this service decides whether the server is written at all,
 * and gives each TypeScript file the generated-file header and the Prettier pass the SDK's own
 * source gets. An SDK without `mcp_server` gets no file, so its output does not change.
 */
export class McpServerWriterService {
  /**
   * @param fileBuilders - what builds the files, in output order.
   * @param fileHeaderService - renders the generated-file header.
   * @param formatter - formats the TypeScript files.
   * @param warningSources - find what the config's owner should know, in output order.
   */
  constructor(
    private readonly fileBuilders: readonly IMcpServerFileBuilder[],
    private readonly fileHeaderService: FileHeaderService,
    private readonly formatter: IFormatter,
    private readonly warningSources: readonly IMcpWarningSource[],
  ) {}

  /**
   * Lists what the config's owner should know of the server before it is written.
   *
   * @param model - the SDK model, as the TypeScript writer writes it.
   * @returns the warnings; none when the config sets no `mcp_server`.
   */
  listWarnings(model: ISdkModel): readonly ITargetWarning[] {
    return this.warningSources.flatMap((source) => source.listWarnings(model));
  }

  /**
   * Writes the server's files.
   *
   * @param model - the SDK model, as the TypeScript writer writes it.
   * @param context - the generator version and the build's SDKJSON.
   * @returns the files, at paths relative to the SDK's root; none when the config sets no `mcp_server`.
   * @throws MissingSdkJsonException when the server is configured and `context.sdkJson` is `null`.
   */
  async write(model: ISdkModel, context: ITargetWriterContext): Promise<readonly IOutputFile[]> {
    const mcpServer = model.typescriptTarget?.mcpServer ?? null;
    if (mcpServer === null) {
      return [];
    }
    const { sdkJson } = context;
    if (sdkJson === null) {
      throw new MissingSdkJsonException();
    }
    const header = this.fileHeaderService.buildSourceFileHeader(
      model.client.fileHeader,
      context.generatorVersion,
    );
    const files = await Promise.all(
      this.fileBuilders.map((builder) => builder.buildFiles({ mcpServer, model, sdkJson })),
    );
    return Promise.all(files.flat().map((file) => this.finishFile(file, header)));
  }

  /**
   * Stamps and formats a TypeScript file, and leaves any other as it is.
   *
   * @param file - the file, as its builder wrote it.
   * @param header - the generated-file header, which goes below a shebang.
   */
  private async finishFile(file: IOutputFile, header: string): Promise<IOutputFile> {
    if (!typeScriptFilePattern.test(file.path)) {
      return file;
    }
    const shebang = shebangPattern.exec(file.content)?.[0] ?? '';
    const content = `${shebang}${header}${file.content.slice(shebang.length)}`;
    return { ...file, ...(await this.formatter.format({ path: file.path, content })) };
  }
}
