import { mcpServerPackageDirectory, PackageManager } from '@stainlex/sdk-model';
import { initialSdkVersion, type IOutputFile, requirePackageName } from '@stainlex/writer-kit';

import { mcpServerDependencies } from '../constants/mcp-server-dependencies.constant.js';
import { sdkCompilerOptions } from '../constants/sdk-compiler-options.constant.js';
import { tsconfigFileName } from '../constants/tsconfig-file-name.constant.js';
import { typescriptTarget } from '../constants/typescript-target.constant.js';
import type { IMcpServerFileBuilder } from '../interfaces/i-mcp-server-file-builder.js';
import type { IMcpServerFileRequest } from '../interfaces/i-mcp-server-file-request.js';
import type { McpNamingService } from './mcp-naming.service.js';
import { toJson } from './to-json.function.js';

/** The ECMAScript version the pinned Stainless servers compile for (`packages/mcp-server/tsconfig.json`). */
const mcpServerTarget = 'es2022';

/**
 * The SDK's root, from the server's package, as each package manager links a folder: npm refuses `link:`, and
 * pnpm and Yarn copy what `file:` names. Not its `dist`, which has no `package.json` of its own
 * (`sdk-build-script.constant.ts`): the root's names what the SDK exports.
 */
const sdkLinkSpecifiers: Readonly<Record<PackageManager, string>> = {
  [PackageManager.pnpm]: 'link:../..',
  [PackageManager.yarn]: 'link:../..',
  [PackageManager.npm]: 'file:../..',
};

/** The compiler: the package's `build` runs it, and so does the code tool, which no import shows. */
const compilerPackage = 'typescript';

/** The package name in an import specifier: `@scope/name` or `name`, without the sub-path. */
const importPattern = /(?:from|import)\s*\(?\s*['"]([^'".][^'"]*)['"]/gu;

/**
 * Writes the files that make the generated MCP server an npm package: `package.json` and `tsconfig.json`
 * (F31, D197).
 *
 * @remarks
 * - `bin` names the server `mcp-server` as every pinned Stainless server does (M9 design appendix E-35), so
 *   `npx <package>` starts it.
 * - `files` ships `dist` and, from `src/`, the docs index, the endpoint tools and the READMEs, because the server reads them when
 *   it starts and `tsc` does not copy them.
 * - `dependencies` are the packages the server's sources import, as `mcpServerDependencies` declares them,
 *   and the compiler; the SDK it serves is linked. A package the sources start to import joins the list
 *   with no edit here.
 * - `mcpName` proves to the MCP Registry that the package is the server's (`McpRegistryFileService`).
 * - The package is published from `publish/`, which `scripts/stage-package.cjs` fills with the SDK's plain version
 *   in place of the link. This one is `private`, so npm refuses to publish the link by mistake.
 * - `deno` is an optional dependency of a server that runs code (`mcpDenoVersions`), so a user whose platform has no
 *   Deno build still installs the server (the code tool then needs `DENO_PATH`).
 * - The package declares no `@types/node`: as in the pinned servers, `tsc` finds the one the SDK declares,
 *   in the `node_modules` above.
 * - Jest and `tests/options.test.ts` (task 753's plan) wait for the flags they test (M9 task 744).
 */
export class McpPackageFilesService implements IMcpServerFileBuilder {
  /**
   * @param sourceFiles - the builders of the server's shipped sources, whose imports decide the dependencies.
   * @param mcpNamingService - names the server in the MCP Registry.
   */
  constructor(
    private readonly sourceFiles: readonly IMcpServerFileBuilder[],
    private readonly mcpNamingService: McpNamingService,
  ) {}

  /** {@inheritDoc IMcpServerFileBuilder.buildFiles} */
  async buildFiles(request: IMcpServerFileRequest): Promise<readonly IOutputFile[]> {
    const { mcpServer, model } = request;
    const sdkPackageName = requirePackageName(model, typescriptTarget);
    const importedPackages = await this.listImportedPackages(request);
    const dependencies = {
      ...Object.fromEntries(
        Object.entries(mcpServerDependencies.server).filter(
          ([name]) => importedPackages.has(name) || name === compilerPackage,
        ),
      ),
      [sdkPackageName]: sdkLinkSpecifiers[model.client.packageManager],
    };
    const mcpName = this.mcpNamingService.toRegistryName(model);
    const packageJson = {
      name: mcpServer.packageName,
      version: initialSdkVersion,
      private: true,
      description: `The MCP server for the ${model.client.className} API`,
      ...(mcpName === null ? {} : { mcpName }),
      license: model.client.license.name,
      type: 'commonjs',
      main: 'dist/index.js',
      types: 'dist/index.d.ts',
      bin: { 'mcp-server': 'dist/index.js' },
      files: ['dist', 'src/docs-index.json', 'src/endpoint-tools.json', 'src/readmes'],
      scripts: { build: 'bash ./build' },
      dependencies,
      devDependencies: mcpServerDependencies.serverDevelopment,
      ...(mcpServer.isCodeToolEnabled
        ? { optionalDependencies: mcpServerDependencies.serverOptional }
        : {}),
    };
    const tsconfig = {
      include: ['src'],
      compilerOptions: {
        ...sdkCompilerOptions,
        target: mcpServerTarget,
        lib: [mcpServerTarget],
        noEmit: false,
        declaration: true,
        rootDir: 'src',
        outDir: 'dist',
      },
    };
    return [
      { path: `${mcpServerPackageDirectory}/package.json`, content: toJson(packageJson) },
      { path: `${mcpServerPackageDirectory}/${tsconfigFileName}`, content: toJson(tsconfig) },
    ];
  }

  /**
   * Finds the packages the server's TypeScript sources import.
   *
   * @param request - the server's options, the SDK model and SDKJSON.
   * @returns the package names, such as `@modelcontextprotocol/sdk`; a relative or `node:` import is none.
   */
  private async listImportedPackages(request: IMcpServerFileRequest): Promise<ReadonlySet<string>> {
    const files = (
      await Promise.all(this.sourceFiles.map((builder) => builder.buildFiles(request)))
    ).flat();
    const specifiers = files
      .filter(({ path }) => path.endsWith('.ts'))
      .flatMap(({ content }) =>
        [...content.matchAll(importPattern)].map(([, specifier]) => specifier ?? ''),
      );
    return new Set(
      specifiers
        .filter((specifier) => !specifier.startsWith('node:'))
        .map((specifier) =>
          specifier
            .split('/')
            .slice(0, specifier.startsWith('@') ? 2 : 1)
            .join('/'),
        ),
    );
  }
}
