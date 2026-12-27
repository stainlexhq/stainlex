import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type ISdkModel, mcpServerPackageDirectory } from '@stainlex/sdk-model';
import {
  ConformanceCallShape,
  type IConformanceBuildVariant,
  type IConformanceDriver,
  type IConformanceOverlayDefault,
  type IConformancePrepareCommand,
  type IMcpDriverManifest,
  type IOutputFile,
  type IToolCommand,
  McpDriverTransport,
  requirePackageName,
  ToolchainKind,
} from '@stainlex/writer-kit';

import { mcpServerDependencies } from '../constants/mcp-server-dependencies.constant.js';
import {
  typescriptCompilerCommand,
  typescriptTarget,
} from '../constants/typescript-target.constant.js';
import type { IDriverTsconfig } from '../interfaces/i-driver-tsconfig.js';
import type { IMcpConformanceDriverParts } from '../interfaces/i-mcp-conformance-driver-parts.js';
import type { IMcpDriverPackageJson } from '../interfaces/i-mcp-driver-package-json.js';
import { readConformanceTemplate } from './read-conformance-template.function.js';
import { toJson } from './to-json.function.js';

/** `conformance/mcp/`, the driver template, from `src/services/` or `dist/services/`. */
const templateDirectory = fileURLToPath(new URL('../../conformance/mcp/', import.meta.url));

/** The repository root, from `src/services/` or `dist/services/`: where the seed's lockfile is. */
const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

/** The lockfile the offline store is seeded with (`tools/seed-sdk-store.mjs`), in a stainlex checkout. */
const seedLockfilePath = 'tools/seeds/mcp-server-pnpm-lock.yaml';

/** The line of the lockfile below which the packages the fixture installs are listed. */
const lockfileDependenciesLine = '    dependencies:\n';

/** The driver's tsconfig, relative to the fixture root. */
const driverTsconfigPath = 'conformance/tsconfig.json';

/** The type package the `node:` imports of the server and the driver need. */
const nodeTypesPackage = '@types/node';

/** Where Deno writes its own path for the driver, which gives it to the server as `DENO_PATH`. */
const denoPathFile = 'build/deno-path.txt';

/** How pnpm says that its store lacks something it may not fetch. */
const storeMissPattern = /ERR_PNPM_NO_OFFLINE_(?:TARBALL|META)/;

/** The driver's tsconfig: the SDK's options, emitting the driver as CommonJS to `build/`. */
const driverTsconfig: IDriverTsconfig = {
  extends: '../sdk/tsconfig.json',
  compilerOptions: {
    noEmit: false,
    outDir: '../build',
    rootDir: '..',
    module: 'commonjs',
    moduleResolution: 'node',
    declaration: false,
    declarationMap: false,
    sourceMap: false,
  },
  include: ['./mcp/**/*.ts'],
};

/**
 * The generated MCP server's conformance driver (F31, M9 task 762): a Node program that starts the compiled server
 * as a user's client does, over stdio or HTTP, and runs each scenario call against it with the MCP SDK's own client.
 *
 * @remarks
 * - It is keyed `mcp` and builds the `typescript` target (D177), with `mcp_server: true` for a fixture that does not
 *   set the key itself. It runs the scenarios of the `mcp` row alone; the loader gives the others their reason
 *   (`addMcpRowExceptions`).
 * - Each transport is a run variant against the one built server.
 * - Its files are written into the fixture beside the SDK, never into customer output: the manifest
 *   `conformance/mcp-manifest.json`, the driver template, and a `package.json` whose packages the server's sources
 *   find in the `node_modules` above them, so the SDK's own files stay as they were written.
 * - The packages are those of `mcpServerDependencies` at exact versions. In a stainlex checkout the install is frozen to
 *   the seed's lockfile and prefers the store, so with the seeded store it reads no network; elsewhere pnpm resolves
 *   them online.
 * - The server runs submitted code in the Deno that stainlex's own toolchain finds, never one the install would fetch.
 */
export class McpConformanceDriver implements IConformanceDriver {
  readonly target = 'mcp';

  /** {@inheritDoc IConformanceDriver.buildTarget} */
  readonly buildTarget = typescriptTarget;

  /** {@inheritDoc IConformanceDriver.sdkDirectoryName} */
  readonly sdkDirectoryName = 'sdk';

  /** {@inheritDoc IConformanceDriver.runVariants} Each is a transport. */
  readonly runVariants: readonly string[] = [McpDriverTransport.stdio, McpDriverTransport.http];

  /** {@inheritDoc IConformanceDriver.buildVariants} */
  readonly buildVariants: readonly IConformanceBuildVariant[] = [
    { name: 'mcp', targetOptions: {} },
  ];

  /**
   * @param parts - the services its files are written with.
   * @param repositoryDirectory - the folder holding `tools/seeds/`; by default the repository the driver ships in.
   */
  constructor(
    private readonly parts: IMcpConformanceDriverParts,
    private readonly repositoryDirectory: string = repositoryRoot,
  ) {}

  /**
   * {@inheritDoc IConformanceDriver.fixtureOverlayDefault}
   *
   * @remarks
   * Not a target option of the build variant, which would replace the settings a fixture gives its server.
   */
  readonly fixtureOverlayDefault = (): IConformanceOverlayDefault => ({
    keyPath: ['options', 'mcp_server'],
    value: true,
    unlessSet: [['options', 'mcp_server']],
  });

  /**
   * {@inheritDoc IConformanceDriver.prepareCommands}
   *
   * @remarks
   * The packages, the SDK's `dist`, the server's `dist`, the driver, then Deno's path. `@types/node` is made to resolve
   * from stainlex's own installation, as for the TypeScript driver.
   */
  prepareCommands(
    resolveInstalledPath: (specifier: string) => string,
    isOffline: boolean,
  ): readonly IConformancePrepareCommand[] {
    const nodeTypes = [
      '--typeRoots',
      dirname(resolveInstalledPath(nodeTypesPackage)),
      '--types',
      'node',
    ];
    const projects = [
      `${this.sdkDirectoryName}/tsconfig.build.json`,
      `${this.sdkDirectoryName}/${mcpServerPackageDirectory}/tsconfig.json`,
      driverTsconfigPath,
    ];
    return [
      {
        command: 'pnpm',
        toolchain: ToolchainKind.pnpm,
        args: [
          'install',
          '--ignore-workspace',
          '--ignore-scripts',
          isOffline ? '--offline' : '--prefer-offline',
          ...(this.readSeedLockfile() === null ? [] : ['--frozen-lockfile']),
        ],
        cacheMissPattern: storeMissPattern,
      },
      ...projects.map((project) => ({
        command: typescriptCompilerCommand,
        toolchain: ToolchainKind.nodePackage,
        args: ['-p', project, ...nodeTypes],
      })),
      {
        command: 'deno',
        toolchain: ToolchainKind.deno,
        args: ['eval', `Deno.writeTextFileSync('${denoPathFile}', Deno.execPath())`],
      },
    ];
  }

  /** {@inheritDoc IConformanceDriver.files} */
  files(model: ISdkModel): readonly IOutputFile[] {
    const { typeScriptConformanceDriver, mcpNamingService } = this.parts;
    const sdkPackageName = requirePackageName(model, typescriptTarget);
    const lockfile = this.readSeedLockfile();
    const manifest: IMcpDriverManifest = {
      serverEntryPath: `${this.sdkDirectoryName}/${mcpServerPackageDirectory}/dist/index.js`,
      baseUrlVariable: mcpNamingService.toBaseUrlVariable(model.client),
      codeToolName: 'execute',
      methods: typeScriptConformanceDriver
        .buildNameMap(model)
        .methods.filter(({ callShape }) => callShape === ConformanceCallShape.request),
    };
    return [
      { path: 'package.json', content: toJson(this.toPackageJson(sdkPackageName)) },
      ...(lockfile === null
        ? []
        : [{ path: 'pnpm-lock.yaml', content: this.linkSdk(lockfile, sdkPackageName) }]),
      { path: 'build/package.json', content: toJson({ type: 'commonjs' }) },
      { path: 'conformance/mcp-manifest.json', content: toJson(manifest) },
      { path: driverTsconfigPath, content: toJson(driverTsconfig) },
      ...typeScriptConformanceDriver.listTemplateFiles(),
      ...readConformanceTemplate(templateDirectory, 'conformance/mcp'),
    ].sort((first, second) => (first.path < second.path ? -1 : 1));
  }

  /** {@inheritDoc IConformanceDriver.runCommand} The run variant is the transport. */
  runCommand(directory: string, runVariant: string): IToolCommand {
    return {
      command: join(directory, 'build', 'conformance', 'mcp', 'driver.js'),
      toolchain: ToolchainKind.nodePackage,
      args: [runVariant],
    };
  }

  /** The seed's lockfile, or `null` outside a stainlex checkout. */
  private readSeedLockfile(): string | null {
    const path = join(this.repositoryDirectory, seedLockfilePath);
    return existsSync(path) ? readFileSync(path, 'utf8').replace(/\r\n/g, '\n') : null;
  }

  /** The packages the server needs, at the exact versions the seed's lockfile has, and the SDK. */
  private toPackageJson(sdkPackageName: string): IMcpDriverPackageJson {
    const { server, serverDevelopment } = mcpServerDependencies;
    const pinned = Object.fromEntries(
      Object.entries(server).map(([name, range]) => [name, range.replace(/^\^/, '')]),
    );
    return {
      name: 'mcp-conformance',
      private: true,
      dependencies: { [sdkPackageName]: `link:./${this.sdkDirectoryName}`, ...pinned },
      devDependencies: serverDevelopment,
    };
  }

  /** The seed's lockfile with the SDK's link, so that a frozen install accepts the `package.json`. */
  private linkSdk(lockfile: string, sdkPackageName: string): string {
    const link = `link:./${this.sdkDirectoryName}`;
    const entry = `      '${sdkPackageName}':\n        specifier: ${link}\n        version: link:${this.sdkDirectoryName}\n`;
    return lockfile.replace(lockfileDependenciesLine, (line) => `${line}${entry}`);
  }
}
