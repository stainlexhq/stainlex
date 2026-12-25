import { mcpServerPackageDirectory } from '@stainlex/sdk-model';
import { initialSdkVersion, type IOutputFile } from '@stainlex/writer-kit';

import { mcpServerDependencies } from '../constants/mcp-server-dependencies.constant.js';
import { sdkCompilerOptions } from '../constants/sdk-compiler-options.constant.js';
import { tsconfigFileName } from '../constants/tsconfig-file-name.constant.js';
import type { IMcpServerFileBuilder } from '../interfaces/i-mcp-server-file-builder.js';
import type { IMcpServerFileRequest } from '../interfaces/i-mcp-server-file-request.js';
import { toJson } from './to-json.function.js';

/** The ECMAScript version the pinned Stainless servers compile for (`packages/mcp-server/tsconfig.json`). */
const mcpServerTarget = 'es2022';

/**
 * Writes the files that make the generated MCP server an npm package: `package.json` and `tsconfig.json`
 * (F31, D197).
 *
 * @remarks
 * `bin` names the server `mcp-server` as every pinned Stainless server does (M9 design appendix E-35), so
 * `npx <package>` starts it. `files` ships the docs index and the READMEs from `src/`, because the server
 * reads them when it starts and `tsc` does not copy them. The dependencies are `mcpServerDependencies` as
 * declared; M9 task 753 narrows them to the imported ones and adds the SDK link, the two-pass build and Jest.
 * The package declares no `@types/node`: as in the pinned servers, `tsc` finds the one the SDK declares, in the
 * `node_modules` above.
 */
export class McpPackageFilesService implements IMcpServerFileBuilder {
  /** {@inheritDoc IMcpServerFileBuilder.buildFiles} */
  buildFiles({ mcpServer, model }: IMcpServerFileRequest): Promise<readonly IOutputFile[]> {
    const packageJson = {
      name: mcpServer.packageName,
      version: initialSdkVersion,
      description: `The MCP server for the ${model.client.className} API`,
      license: model.client.license.name,
      type: 'commonjs',
      main: 'dist/index.js',
      types: 'dist/index.d.ts',
      bin: { 'mcp-server': 'dist/index.js' },
      files: ['dist', 'src/docs-index.json', 'src/readmes'],
      scripts: { build: 'tsc -p tsconfig.json' },
      dependencies: mcpServerDependencies.server,
      devDependencies: mcpServerDependencies.serverDevelopment,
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
    return Promise.resolve([
      { path: `${mcpServerPackageDirectory}/package.json`, content: toJson(packageJson) },
      { path: `${mcpServerPackageDirectory}/${tsconfigFileName}`, content: toJson(tsconfig) },
    ]);
  }
}
