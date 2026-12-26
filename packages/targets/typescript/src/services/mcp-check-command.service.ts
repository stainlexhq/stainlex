import { type ISdkModel, mcpServerPackageDirectory } from '@stainlex/sdk-model';
import {
  checkedSdkPathToken,
  type ICheckWorkspace,
  type ITargetCheckCommand,
  requirePackageName,
  TargetCheckStep,
  ToolchainKind,
} from '@stainlex/writer-kit';

import {
  mcpCheckPackageFolder,
  mcpCheckScript,
  mcpCheckScriptName,
} from '../constants/mcp-check-script.constant.js';
import { mcpServerDependencies } from '../constants/mcp-server-dependencies.constant.js';
import { sdkDevDependencies } from '../constants/sdk-dev-dependencies.constant.js';
import {
  typescriptCompilerCommand,
  typescriptTarget,
} from '../constants/typescript-target.constant.js';
import type { TypeScriptPackageFilesService } from './typescript-package-files.service.js';

/** The packages with the declarations that the server's sources compile against. */
const nodeTypesPackage = '@types/node';
const yargsTypesPackage = '@types/yargs';

/**
 * Lists the commands that check the generated MCP server's package (F31, M9 task 765): its types and its build, then
 * whether the built server starts and offers a tool.
 *
 * @remarks
 * - The server imports the SDK by its package name, so the SDK is compiled first, into the workspace's `node_modules`.
 *   `--noCheck`, because the SDK's own lint step has just checked its types.
 * - The server is compiled with its own `tsconfig.json`, which is what its `build` script runs. The rest of that
 *   script, which fills `publish/` and packs the bundle, is for a release and installs packages again: it is not run.
 * - The compiler is the one the server declares, not stainlex's.
 * - A server with both tools off is not started: it could not, and the build says so itself (`MCP/NoToolsEnabled`).
 * - `deno` and the bundler are not installed: nothing here runs code or packs.
 */
export class McpCheckCommandService {
  /**
   * @param typeScriptPackageFilesService - says which packages the SDK itself needs at run time.
   */
  constructor(
    private readonly typeScriptPackageFilesService: Pick<
      TypeScriptPackageFilesService,
      'buildDependencyFields'
    >,
  ) {}

  /**
   * Lists the commands, in the order they run.
   *
   * @param model - the SDK model.
   * @returns the commands, which share one workspace; none when the config sets no `mcp_server`.
   */
  listCheckCommands(model: ISdkModel): readonly ITargetCheckCommand[] {
    const mcpServer = model.typescriptTarget?.mcpServer ?? null;
    if (mcpServer === null) {
      return [];
    }
    const sdkFolder = `node_modules/${requirePackageName(model, typescriptTarget)}`;
    const workspace = this.buildWorkspace(model, sdkFolder);
    const compiler = { command: typescriptCompilerCommand, toolchain: ToolchainKind.nodePackage };
    const startCommand: ITargetCheckCommand = {
      step: TargetCheckStep.test,
      command: mcpCheckScriptName,
      toolchain: ToolchainKind.nodePackage,
      args: [],
      workspace,
    };
    return [
      {
        ...compiler,
        step: TargetCheckStep.lint,
        args: [
          ...['-p', `${checkedSdkPathToken}/tsconfig.build.json`],
          ...['--noCheck', '--outDir', `${sdkFolder}/dist`],
          // The packages are installed in the folder above the workspace, and not above the SDK.
          ...['--typeRoots', '../node_modules/@types', '--types', 'node'],
        ],
        workspace,
      },
      {
        ...compiler,
        step: TargetCheckStep.lint,
        args: ['-p', `${mcpCheckPackageFolder}/tsconfig.json`],
        workspace,
      },
      ...(mcpServer.isCodeToolEnabled || mcpServer.isDocsToolEnabled ? [startCommand] : []),
    ];
  }

  /** Describes the folder the commands run in: the SDK's manifest, the server's package and the script. */
  private buildWorkspace(model: ISdkModel, sdkFolder: string): ICheckWorkspace {
    const { dependencies, peerDependencies } =
      this.typeScriptPackageFilesService.buildDependencyFields(model);
    return {
      subject: 'MCP server',
      packages: {
        ...dependencies,
        ...peerDependencies,
        ...mcpServerDependencies.server,
        [nodeTypesPackage]: sdkDevDependencies[nodeTypesPackage],
        [yargsTypesPackage]: mcpServerDependencies.serverDevelopment[yargsTypesPackage],
      },
      copies: [
        { from: 'package.json', to: `${sdkFolder}/package.json` },
        { from: mcpServerPackageDirectory, to: mcpCheckPackageFolder },
      ],
      files: [{ path: mcpCheckScriptName, content: mcpCheckScript }],
    };
  }
}
