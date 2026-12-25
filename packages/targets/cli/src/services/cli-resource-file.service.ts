import type { IOutputFile } from '@stainlex/writer-kit';

import { toTypedCommand } from '../constants/cli-command-name.constant.js';
import { toImportLines } from '../constants/cli-go-source.constant.js';
import { standardImports } from '../constants/cli-resource-source.constant.js';
import type { ICliCommandGroup } from '../interfaces/i-cli-command-group.js';
import type { ICliCommandLeaf } from '../interfaces/i-cli-command-leaf.js';
import type { ICliCommandSource } from '../interfaces/i-cli-command-source.js';
import type { ICliGoImport } from '../interfaces/i-cli-go-import.js';
import type { ICliWriteContext } from '../interfaces/i-cli-write-context.js';
import type { CliCommandRenderer } from './cli-command-renderer.service.js';
import type { CliFlagMapper } from './cli-flag-mapper.service.js';
import type { CliHandlerRenderer } from './cli-handler-renderer.service.js';

/**
 * The file of the `$client` commands, without `.go`. No resource has it: a resource's file ends in `_`
 * only when the runtime has its name (`reservedFileStems`).
 */
const clientFileStem = 'client_';

/** The paths of the standard library's packages, which a file imports in a group of their own. */
const standardPaths: readonly string[] = Object.values(standardImports).map(({ path }) => path);

/**
 * Writes `pkg/cmd/<resource>.go`: a resource's commands and the functions that run them (F30, M10 task 806;
 * design §3.2, appendix A.9 and A.10).
 */
export class CliResourceFileService {
  /**
   * @param cliFlagMapper - maps each method's parameters to flags.
   * @param cliCommandRenderer - writes each command's variable.
   * @param cliHandlerRenderer - writes each command's function.
   */
  constructor(
    private readonly cliFlagMapper: CliFlagMapper,
    private readonly cliCommandRenderer: CliCommandRenderer,
    private readonly cliHandlerRenderer: CliHandlerRenderer,
  ) {}

  /**
   * Writes every resource's file.
   *
   * @param context - what the CLI is written from.
   * @returns the `$client` commands' file, when there are any, then each group's, in tree order.
   */
  buildFiles(context: ICliWriteContext): IOutputFile[] {
    const { clientCommands, groups } = context.tree;
    return [
      ...(clientCommands.length === 0
        ? []
        : [
            this.buildFile(
              { fileStem: clientFileStem, leaves: clientCommands, resourcePath: [] },
              context,
            ),
          ]),
      ...groups.map((group) => this.buildFile(group, context)),
    ];
  }

  /** One file: its imports, then each command with its function. */
  private buildFile(
    {
      fileStem,
      leaves,
      resourcePath,
    }: Pick<ICliCommandGroup, 'fileStem' | 'leaves' | 'resourcePath'>,
    context: ICliWriteContext,
  ): IOutputFile {
    const declarations = leaves
      .map((leaf) => this.toSource(leaf, resourcePath, context))
      .flatMap((source) => [
        this.cliCommandRenderer.renderCommand(source, context),
        this.cliHandlerRenderer.renderHandler(source, context),
      ]);
    const lines = [
      'package cmd',
      '',
      ...this.buildImportLines(declarations.flatMap(({ imports }) => imports)),
      ...declarations.flatMap((declaration) => ['', ...declaration.lines]),
    ];
    return {
      path: `pkg/cmd/${fileStem}.go`,
      content: `${context.header}${lines.join('\n')}\n`,
    };
  }

  /** What one command is written from. */
  private toSource(
    leaf: ICliCommandLeaf,
    resourcePath: readonly string[],
    { model }: ICliWriteContext,
  ): ICliCommandSource {
    return {
      leaf,
      resourcePath,
      flags: this.cliFlagMapper.mapFlags(leaf, model),
      typedCommand: toTypedCommand(resourcePath, leaf.method.name),
    };
  }

  /** The import block: the standard library, then the rest, each package once. */
  private buildImportLines(imports: readonly ICliGoImport[]): string[] {
    const unique = [...new Map(imports.map((goImport) => [goImport.path, goImport])).values()];
    const isStandard = ({ path }: ICliGoImport): boolean => standardPaths.includes(path);
    return [
      'import (',
      ...toImportLines(unique.filter(isStandard)),
      '',
      ...toImportLines(unique.filter((goImport) => !isStandard(goImport))),
      ')',
    ];
  }
}
