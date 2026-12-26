import { dirname, join } from 'node:path';

import { type ISdkModel, PackageManager } from '@stainlex/sdk-model';
import {
  type ICheckConfigContext,
  initialSdkVersion,
  type IOutputFile,
  requirePackageName,
} from '@stainlex/writer-kit';

import {
  readmeCheckTsconfig,
  readmeCheckTsconfigFileName,
} from '../constants/readme-check-tsconfig.constant.js';
import {
  snippetCheckTsconfig,
  snippetCheckTsconfigFileName,
} from '../constants/snippet-check-tsconfig.constant.js';
import {
  resolveSdkBuildAllScript,
  sdkBuildScript,
} from '../constants/sdk-build-script.constant.js';
import {
  buildBootstrapScript,
  buildCiWorkflow,
  buildFormatScript,
  buildLintScript,
} from '../constants/sdk-repository-files.constant.js';
import { sdkCompilerOptions } from '../constants/sdk-compiler-options.constant.js';
import { sdkDevDependencies } from '../constants/sdk-dev-dependencies.constant.js';
import { sdkJestConfig, sdkJestPresetExpansion } from '../constants/sdk-jest-config.constant.js';
import { sdkMockScript } from '../constants/sdk-mock-script.constant.js';
import { resolveSdkPnpmWorkspace } from '../constants/sdk-pnpm-workspace.constant.js';
import { sdkPostprocessScript } from '../constants/sdk-postprocess-script.constant.js';
import { sdkTestScript } from '../constants/sdk-test-script.constant.js';
import {
  sdkWebSocketDependencies,
  webSocketPeerPackageName,
  webSocketPeerRange,
} from '../constants/sdk-web-socket-dependencies.constant.js';
import { sdkWebhookDependencies } from '../constants/sdk-webhook-dependencies.constant.js';
import { tsconfigFileName } from '../constants/tsconfig-file-name.constant.js';
import { typeScriptCommentMarker } from '../constants/typescript-comment-marker.constant.js';
import { typescriptTarget } from '../constants/typescript-target.constant.js';
import { hasWrittenWebSocketMethod } from '../constants/web-socket-method.constant.js';
import { hasWrittenVerifiedWebhookMethod } from '../constants/webhook-method.constant.js';
import type { ISdkExportConditions } from '../interfaces/i-sdk-package-exports.js';
import type { ISdkPackageDependencyFields } from '../interfaces/i-sdk-package-dependency-fields.js';
import { buildNpmPackageFields } from './build-npm-package-fields.function.js';
import type { FileHeaderService } from './file-header.service.js';
import { toJson } from './to-json.function.js';
import type { TypeScriptExportsMapService } from './typescript-exports-map.service.js';

/** The directories the SDK's sources and tests live in, relative to the package root. */
const sourceDirectories = ['src', 'tests', 'examples'];

/** Characters that mean something in a regular expression, which a package name may contain (`.`). */
const regularExpressionSpecials = /[.*+?^$()|[\]\\{}]/g;

/** The check-only Jest config, a name Jest finds on its own in the directory it runs in. */
const checkJestConfigFileName = 'jest.config.json';

/** The package whose transformer the SDK's Jest preset names. */
const tsJestPackageName = 'ts-jest';

/** What opens a comment line in a shell script, so in each of the SDK's `scripts/*`. */
const scriptCommentMarker = '#';

/**
 * The package files whose header takes the `//` marker: TypeScript, and the CommonJS post-process
 * script, which Node would fail to parse with a `#` line.
 */
const javaScriptCommentedExtensions = ['.ts', '.cjs'];

/** The scope of the type packages the SDK declares, `@types/node` and `@types/jest`. */
const typesScope = '@types/';

/**
 * Writes the files that turn a generated TypeScript source tree into an npm package that builds,
 * type-checks and tests: `package.json`, the tsconfigs, `jest.config.ts`, the bootstrap, build, format,
 * lint and test scripts, and the CI workflow (`.github/workflows/ci.yml`, F34, M2c task 107).
 *
 * @remarks
 * Shaped like a lithic-node v0.143.0 repository (F34). The package has no `dependencies`: the SDK
 * runs on native `fetch` alone (P4). The one exception is an SDK with a written verified
 * webhook-unwrap method, which depends on `standardwebhooks` at the reference's range (F17, F21;
 * `hasWrittenVerifiedWebhookMethod`, the same rule the writer imports it by). An SDK with a written
 * websocket method also declares `ws` as a
 * peer dependency at the reference's range (OD-27), optional unless
 * `settings.require_websocket_dependencies` (D23, MB-6), and `ws`
 * and `@types/ws` as devDependencies, so its own lint and tests resolve them (F21; OA `package.json`,
 * WS-M2b 7). Whether it has one is the target's own rule, `hasWrittenWebSocketMethod`, so the
 * dependency is declared exactly when the WebSocket classes and runtime are written. The test scripts are run through `bash` by `package.json`
 * because `IOutputFile` cannot carry an executable bit, so they work from a fresh clone either way.
 *
 * `settings.file_header` (F34) is written at the top of each source file here, `jest.config.ts` and
 * every `scripts/*` file, behind its own comment marker and, in a script, after the shebang. The JSON
 * files, which cannot hold a comment, carry none.
 *
 * The package builds as CommonJS and as ES modules into `dist` (`scripts/build`), and resolves
 * through an `exports` map in AN's shape (F21 acceptance 2, TS-5; AN-M2c 5, 6).
 */
export class TypeScriptPackageFilesService {
  /**
   * @param fileHeaderService - builds the `settings.file_header` comment block, as the writer's own
   *   files carry it.
   * @param exportsMapService - builds the `exports` map of `package.json` from the written paths.
   */
  constructor(
    private readonly fileHeaderService: FileHeaderService,
    private readonly exportsMapService: TypeScriptExportsMapService,
  ) {}

  /**
   * Builds the package files for one SDK.
   *
   * @param model - the SDK model, which names the client and the package.
   * @param sourcePaths - the POSIX paths of the files the target writer wrote, from which the
   *   `exports` map takes the root modules and directories under `src/`.
   * @returns the files, in path order so the output is the same on every run (P3).
   * @throws MissingPackageNameException when the model names no TypeScript package.
   */
  build(model: ISdkModel, sourcePaths: readonly string[]): readonly IOutputFile[] {
    const packageName = requirePackageName(model, typescriptTarget);
    const { packageManager } = model.client;
    const mcpServer = model.typescriptTarget?.mcpServer ?? null;
    const hasPackages = mcpServer !== null;
    const files = [
      { path: '.github/workflows/ci.yml', content: buildCiWorkflow(packageManager) },
      { path: 'jest.config.ts', content: this.buildJestConfig(packageName, hasPackages) },
      {
        path: 'package.json',
        content: this.buildPackageJson(
          model,
          packageName,
          this.exportsMapService.build(sourcePaths),
        ),
      },
      ...(packageManager === PackageManager.pnpm
        ? [{ path: 'pnpm-workspace.yaml', content: resolveSdkPnpmWorkspace(mcpServer) }]
        : []),
      { path: 'scripts/bootstrap', content: buildBootstrapScript(packageManager, hasPackages) },
      { path: 'scripts/build', content: sdkBuildScript },
      { path: 'scripts/build-all', content: resolveSdkBuildAllScript(hasPackages) },
      { path: 'scripts/format', content: buildFormatScript(packageManager) },
      { path: 'scripts/lint', content: buildLintScript(packageManager) },
      { path: 'scripts/mock', content: sdkMockScript },
      { path: 'scripts/test', content: sdkTestScript },
      { path: 'scripts/utils/postprocess-files.cjs', content: sdkPostprocessScript },
      { path: 'tsconfig.build.json', content: this.buildBuildTsconfig() },
      { path: 'tsconfig.deno.json', content: this.buildDenoTsconfig() },
      { path: 'tsconfig.dist-src.json', content: this.buildDistSourceTsconfig() },
      { path: tsconfigFileName, content: this.buildTsconfig(packageName) },
    ];
    return files.map((file) => this.stampFileHeader(file, model.client.fileHeader));
  }

  /**
   * Writes `settings.file_header` at the top of a source file, and leaves any other file as it is.
   *
   * @param file - a package file.
   * @param fileHeader - `settings.file_header`, or `null` when the config sets none.
   * @returns the file with the header as comments: a `.ts` file, and the `.cjs` post-process
   *   script, start with it as `//` comments; a shell script, under `scripts/` and not JSON, keeps
   *   its shebang first and has it below as `#` comments. A file that is neither is returned
   *   unchanged, as is any file when there is no header.
   */
  private stampFileHeader(file: IOutputFile, fileHeader: string | null): IOutputFile {
    if (javaScriptCommentedExtensions.some((extension) => file.path.endsWith(extension))) {
      const block = this.fileHeaderService.buildCommentBlock(fileHeader, typeScriptCommentMarker);
      return block === '' ? file : { ...file, content: `${block}\n${file.content}` };
    }
    const isScript = file.path.startsWith('scripts/') && !file.path.endsWith('.json');
    return isScript ? { ...file, content: this.stampScript(file.content, fileHeader) } : file;
  }

  /**
   * Writes `settings.file_header` at the top of a shell script as `#` comments.
   *
   * @param content - the script.
   * @param fileHeader - `settings.file_header`, or `null` when the config sets none.
   * @returns the script unchanged when there is no header. Otherwise the header block: after the
   *   shebang when the first line is one (`#!`), so the interpreter still finds it, else first.
   */
  stampScript(content: string, fileHeader: string | null): string {
    const block = this.fileHeaderService.buildCommentBlock(fileHeader, scriptCommentMarker);
    if (block === '') {
      return content;
    }
    if (!content.startsWith('#!')) {
      return `${block}\n${content}`;
    }
    const [shebang = '', ...body] = content.split('\n');
    return `${shebang}\n\n${block}\n${body.join('\n').replace(/^\n+/, '')}`;
  }

  /**
   * Builds the configs the SDK's lint and test steps run with, held outside the SDK's tree, so the
   * steps find their toolchain in stainlex's installation rather than above the SDK (ruling G42).
   *
   * @param model - the SDK model, which names the package.
   * @param context - the SDK directory, the directory these configs go in, and the toolchain.
   * @returns `jest.config.json`, `tsconfig.json` and `tsconfig.readme.json`, with paths relative
   *   to `context.configDirectory`. The checks run in that directory, where `tsc -p tsconfig.json`
   *   and `jest` each find their config, and the README block check runs
   *   `tsc -p tsconfig.readme.json`.
   * @throws MissingPackageNameException when `targets.typescript.package_name` is absent.
   * @remarks
   * - The tsconfig extends the SDK's own, so it checks exactly the SDK's files with its options,
   *   and adds only where the SDK's `@types` devDependencies are installed: the same set its
   *   `package.json` declares, so a websocket SDK's `@types/ws` is found with the rest (OD-28).
   * - A runtime dependency, such as a webhook SDK's `standardwebhooks`, ships its own types, so
   *   it is mapped by `paths` to the toolchain's copy for tsc, and by `moduleNameMapper` for Jest.
   *   `paths` replaces the SDK's own, so its package-name mapping is repeated, absolute.
   * - The Jest config is the SDK's `jest.config.ts` with its preset written out, because the preset
   *   names its transformer `ts-jest`, which Jest would look for above the SDK. Its `rootDir` is
   *   the SDK, and ts-jest type-checks with the check-only tsconfig.
   * - The SDK's own `jest.config.ts` is not read: Jest would need ts-node to load it.
   */
  buildCheckConfigFiles(model: ISdkModel, context: ICheckConfigContext): readonly IOutputFile[] {
    const packageName = requirePackageName(model, typescriptTarget);
    const dependencyFields = this.buildDependencyFields(model);
    const typePackageNames = Object.keys(dependencyFields.devDependencies).filter((name) =>
      name.startsWith(typesScope),
    );
    const typeRoots = typePackageNames.map((name) =>
      dirname(context.resolvePackageDirectory(name)),
    );
    const runtimeDirectories = Object.entries(dependencyFields.dependencies ?? {}).map(
      ([name]) => ({ name, directory: context.resolvePackageDirectory(name) }),
    );
    const checkJestConfig = {
      rootDir: context.sdkPath,
      testEnvironment: sdkJestConfig.testEnvironment,
      extensionsToTreatAsEsm: sdkJestPresetExpansion.extensionsToTreatAsEsm,
      transform: {
        [sdkJestPresetExpansion.transformPattern]: [
          context.resolvePackageDirectory(tsJestPackageName),
          {
            ...sdkJestPresetExpansion.transformOptions,
            tsconfig: join(context.configDirectory, tsconfigFileName),
          },
        ],
      },
      moduleNameMapper: {
        ...this.buildModuleNameMapper(packageName),
        ...Object.fromEntries(
          runtimeDirectories.map(({ name, directory }) => [`^${escapeName(name)}$`, directory]),
        ),
      },
      modulePathIgnorePatterns: sdkJestConfig.modulePathIgnorePatterns,
      testPathIgnorePatterns: sdkJestConfig.testPathIgnorePatterns,
    };
    const checkTsconfig = {
      extends: join(context.sdkPath, tsconfigFileName),
      compilerOptions: {
        typeRoots: [...new Set(typeRoots)],
        types: typePackageNames.map((name) => name.slice(typesScope.length)),
        ...(runtimeDirectories.length === 0
          ? {}
          : {
              paths: {
                ...buildPackagePaths(packageName, join(context.sdkPath, 'src')),
                ...Object.fromEntries(
                  runtimeDirectories.map(({ name, directory }) => [name, [directory]]),
                ),
              },
            }),
      },
    };
    return [
      { path: checkJestConfigFileName, content: toJson(checkJestConfig) },
      { path: tsconfigFileName, content: toJson(checkTsconfig) },
      { path: readmeCheckTsconfigFileName, content: toJson(readmeCheckTsconfig) },
    ];
  }

  /**
   * Builds the config that type-checks the generated snippets against the SDK.
   *
   * @returns `tsconfig.snippets.json`, relative to the check-only directory, where it extends the
   *   `tsconfig.json` `buildCheckConfigFiles` writes.
   */
  buildSnippetCheckConfigFile(): IOutputFile {
    return { path: snippetCheckTsconfigFileName, content: toJson(snippetCheckTsconfig) };
  }

  /**
   * Writes `package.json`.
   *
   * @param model - the SDK model, for the client's name.
   * @param packageName - the npm package name.
   * @param exportsMap - the `exports` map.
   * @remarks `main` and `types` stay, for resolvers that ignore `exports` (`moduleResolution:
   *   node`). `exports` comes last, as in AN's `package.json` (AN-M2c 6).
   */
  private buildPackageJson(
    model: ISdkModel,
    packageName: string,
    exportsMap: Readonly<Record<string, ISdkExportConditions>>,
  ): string {
    return toJson({
      name: packageName,
      version: initialSdkVersion,
      description: `The ${model.client.className} TypeScript library`,
      ...buildNpmPackageFields(model),
      type: 'commonjs',
      main: 'dist/index.js',
      types: 'dist/index.d.ts',
      files: ['dist'],
      scripts: {
        build: 'bash ./scripts/build-all',
        fix: 'bash ./scripts/format',
        format: 'bash ./scripts/format',
        lint: 'bash ./scripts/lint',
        mock: 'bash ./scripts/mock',
        test: 'bash ./scripts/test',
      },
      ...this.buildDependencyFields(model),
      exports: exportsMap,
    });
  }

  /**
   * Writes the dependency fields of `package.json`: `standardwebhooks` for an SDK with a written
   * verified webhook-unwrap method, the devDependencies, and for an SDK with a written websocket
   * method the `ws` peer.
   *
   * @param model - the SDK model.
   * @returns `dependencies` when there is one, then the fields `buildDevAndPeerFields` writes, in
   *   the order npm writes them.
   */
  private buildDependencyFields(model: ISdkModel): ISdkPackageDependencyFields {
    return {
      ...(hasWrittenVerifiedWebhookMethod(model) ? { dependencies: sdkWebhookDependencies } : {}),
      ...this.buildDevAndPeerFields(model),
    };
  }

  /**
   * Writes the devDependencies, and for an SDK with a written websocket method the `ws` peer.
   *
   * @param model - the SDK model, which says whether the SDK has a websocket method and whether
   *   `settings.require_websocket_dependencies` makes `ws` required.
   * @returns `devDependencies`, sorted by name as npm writes them, then `peerDependencies` (`ws` at
   *   the reference's range, OD-27) and, unless `ws` is required, `peerDependenciesMeta` marking it
   *   optional.
   */
  private buildDevAndPeerFields(model: ISdkModel): ISdkPackageDependencyFields {
    if (!hasWrittenWebSocketMethod(model)) {
      return { devDependencies: sdkDevDependencies };
    }
    const devDependencies = Object.fromEntries(
      Object.entries({ ...sdkDevDependencies, ...sdkWebSocketDependencies }).sort(
        ([first], [second]) => (first < second ? -1 : 1),
      ),
    );
    const peerDependencies = { [webSocketPeerPackageName]: webSocketPeerRange };
    return model.client.requiresWebSocketDependencies
      ? { devDependencies, peerDependencies }
      : {
          devDependencies,
          peerDependencies,
          peerDependenciesMeta: { [webSocketPeerPackageName]: { optional: true } },
        };
  }

  /**
   * Writes `tsconfig.json`, which type-checks the sources and the tests and lets both import the
   * package by its own name.
   *
   * @param packageName - the npm package name, mapped to `src/index.ts`.
   */
  private buildTsconfig(packageName: string): string {
    return toJson({
      include: sourceDirectories,
      compilerOptions: {
        ...sdkCompilerOptions,
        paths: buildPackagePaths(packageName, './src'),
      },
    });
  }

  /**
   * Writes `tsconfig.build.json`, which compiles `src` alone to `dist` with declarations.
   */
  private buildBuildTsconfig(): string {
    return toJson({
      extends: './tsconfig.json',
      include: ['src'],
      compilerOptions: { noEmit: false, declaration: true, rootDir: 'src', outDir: 'dist' },
    });
  }

  /**
   * Writes `tsconfig.dist-src.json`, the editor config AN's build copies into `dist/src` as
   * `tsconfig.json`, so an editor that follows declaration maps into the published sources shows
   * no errors there (AN-M2c 5, 7: the published `src/tsconfig.json`).
   *
   * @remarks
   * Inert in a generated SDK: `scripts/build` publishes no `src` and emits no declaration maps (the
   * parity harness compiles `tsconfig.build.json` as it is). It is written for the reference layout,
   * ready for a build that publishes sources. Nothing runs it, and it does not run until a build
   * writes its input: its `include` names an `index.ts` beside it, which exists only once copied
   * into `dist/src`, so `tsc -p` on it at the SDK root reports no inputs (TS18003).
   */
  private buildDistSourceTsconfig(): string {
    return toJson({
      include: ['index.ts'],
      compilerOptions: {
        target: 'ES2015',
        lib: ['DOM', 'DOM.Iterable', 'ES2018'],
        moduleResolution: 'node',
      },
    });
  }

  /**
   * Writes `tsconfig.deno.json`, which type-checks a Deno build in `dist-deno` with the SDK's
   * options and emits nothing (AN-M2c 5).
   *
   * @remarks
   * Only the keys that take effect with `noEmit` are written. Nothing writes `dist-deno` yet: AN's
   * `scripts/build` runs a `scripts/build-deno` only when one exists, and AN ships none (AN-M2c 5),
   * so the file is the reference layout's, inert until a Deno build is added (UNCONFIRMED: what a
   * Deno build writes there). Nothing runs it, and it does not run until a build writes its input:
   * `tsc -p tsconfig.deno.json` reports no inputs (TS18003) while `dist-deno` is absent.
   */
  private buildDenoTsconfig(): string {
    return toJson({
      extends: './tsconfig.json',
      include: ['dist-deno'],
      exclude: [],
      compilerOptions: { rootDir: './dist-deno', lib: ['es2020', 'DOM'], noEmit: true },
    });
  }

  /**
   * Writes `jest.config.ts`: ts-jest, the Node environment, and a mapping so a test can import the
   * package by name.
   *
   * @param packageName - the npm package name.
   * @param hasPackages - whether the SDK has packages beside it, which are not Jest's: a built server holds two
   *   `package.json` files of one name, and Jest warns of that on every run.
   */
  private buildJestConfig(packageName: string, hasPackages: boolean): string {
    const moduleNameMapperLines = Object.entries(this.buildModuleNameMapper(packageName)).map(
      ([pattern, replacement]) => `    ${toQuoted(pattern)}: ${toQuoted(replacement)},`,
    );
    const packagePaths = hasPackages ? ['<rootDir>/packages/'] : [];
    return `import type { JestConfigWithTsJest } from 'ts-jest';

const config: JestConfigWithTsJest = {
  preset: ${toQuoted(sdkJestConfig.preset)},
  testEnvironment: ${toQuoted(sdkJestConfig.testEnvironment)},
  moduleNameMapper: {
${moduleNameMapperLines.join('\n')}
  },
  modulePathIgnorePatterns: ${toQuotedList([...sdkJestConfig.modulePathIgnorePatterns, ...packagePaths])},
  testPathIgnorePatterns: ${toQuotedList(sdkJestConfig.testPathIgnorePatterns)},
};

export default config;
`;
  }

  /**
   * Maps the package's own name to its sources, so a test imports the SDK as a user would.
   *
   * @param packageName - the npm package name.
   * @returns the Jest `moduleNameMapper`: the bare name first, then its subpaths.
   */
  private buildModuleNameMapper(packageName: string): Record<string, string> {
    const escapedName = escapeName(packageName);
    return {
      [`^${escapedName}$`]: '<rootDir>/src/index.ts',
      [`^${escapedName}/(.*)$`]: '<rootDir>/src/$1',
    };
  }
}

/**
 * Maps a package's own name to its sources, as a tsconfig's `paths`: the one rule for the SDK's
 * own tsconfig and for the check-only one, which must repeat it because `paths` replaces the
 * extended config's.
 *
 * @param packageName - the npm package name.
 * @param sourceDirectory - the SDK's `src`: `./src` in its own tsconfig, absolute in a check one.
 * @returns `<pkg>/*` to `<src>/*`, and `<pkg>` to `<src>/index.ts`.
 */
function buildPackagePaths(packageName: string, sourceDirectory: string): Record<string, string[]> {
  return {
    [`${packageName}/*`]: [`${sourceDirectory}/*`],
    [packageName]: [`${sourceDirectory}/index.ts`],
  };
}

/**
 * Escapes a package name for a regular expression, such as a Jest `moduleNameMapper` key.
 *
 * @param packageName - the package name, which may hold `.`.
 * @returns the name with each special character escaped.
 */
function escapeName(packageName: string): string {
  return packageName.replace(regularExpressionSpecials, '\\$&');
}

/**
 * Writes a string as a single-quoted TypeScript literal.
 *
 * @param text - the string. It never holds a quote: it is a package name pattern or a fixed path.
 * @returns the literal, with each backslash written twice.
 */
function toQuoted(text: string): string {
  return `'${text.replaceAll('\\', '\\\\')}'`;
}

/**
 * Writes strings as a single-line TypeScript array of quoted literals.
 *
 * @param items - the strings.
 */
function toQuotedList(items: readonly string[]): string {
  return `[${items.map(toQuoted).join(', ')}]`;
}
