import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import type { IParityWriterCheck } from '@stainlex/migrate';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IScratchFile } from '@stainlex/surface';
import { createTypescriptModule } from '@stainlex/target-typescript';
import { TargetCheckStep } from '@stainlex/writer-kit';

import type { ICheckTsconfig } from './interfaces/i-check-tsconfig.js';
import type { ITypesVersionsManifest } from './interfaces/i-types-versions-manifest.js';

/** The target the writer check is the type-check of. */
const typescriptTarget = 'typescript';

const nodeRequire = createRequire(import.meta.url);

const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);

/** The check-only `tsconfig.json` the TypeScript writer builds (`buildCheckConfigFiles`). */
const checkTsconfigName = 'tsconfig.json';

/**
 * Finds a package in the baseline's installed test toolchain, else in stainlex's own installation,
 * as the build's check runner does (`CheckCommandRunnerService.resolveInstalledPath`, ruling G42):
 * the first `node_modules` above this file that holds it.
 *
 * @param packageName - the package, for example `@types/jest`.
 * @param baselineModules - the baseline toolchain's `node_modules`, or `null` for none.
 * @returns its directory.
 * @throws Error when it is not installed.
 */
function resolveInstalledPackage(packageName: string, baselineModules: string | null): string {
  const found = [
    ...(baselineModules === null ? [] : [baselineModules]),
    ...(nodeRequire.resolve.paths(packageName) ?? []),
  ]
    .map((directory) => join(directory, packageName))
    .find((candidate) => existsSync(candidate));
  if (found === undefined) {
    throw new Error(`${packageName} is not installed with stainlex.`);
  }
  return found;
}

/**
 * Builds the SDK model of a config and a spec through the model pipeline's own services: the config
 * loaded and validated, its editions resolved, the spec loaded, then the model built for the
 * TypeScript target with its writer's reserved names.
 *
 * @param configPath - the config.
 * @param specPath - the spec.
 * @returns the model.
 * @throws Error when either does not load.
 * @remarks
 * No spec transform is applied: neither config this proof builds (the anthropic derivation and
 * kernel/hypeman) declares one. Only the package name and the dependency fields are read from the
 * model, by `buildCheckConfigFiles`.
 */
async function buildModel(configPath: string, specPath: string): Promise<ISdkModel> {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(configPath, collector);
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [specPath],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error(`${configPath} or ${specPath} did not load.`);
  }
  return sdkModelBuilderService.build(
    {
      spec,
      configDocument,
      config,
      editions: configModule.editionService.resolve(config, collector, configDocument.positions),
      extensionScanTargets: {
        enabledTargets: [typescriptTarget],
        generatedTargets: [typescriptTarget],
      },
      reservedTypeNames: typeScriptWriter.reservedTypeNames,
    },
    collector,
  );
}

/**
 * Reads the path mappings a check tsconfig carries, or else the SDK's own, with the SDK's relative
 * targets made absolute, since the check tsconfig sits outside the SDK.
 *
 * @param checkTsconfig - the writer's check-only tsconfig.
 * @param sdkPath - the SDK the check runs on.
 * @returns each pattern and its targets.
 */
function readPathMappings(
  checkTsconfig: ICheckTsconfig,
  sdkPath: string,
): Record<string, string[]> {
  const ownPaths = checkTsconfig.compilerOptions?.paths;
  if (ownPaths !== undefined) {
    return ownPaths;
  }
  const sdkTsconfig = readTsconfig(readFileSync(join(sdkPath, checkTsconfigName), 'utf8'));
  return Object.fromEntries(
    Object.entries(sdkTsconfig.compilerOptions?.paths ?? {}).map(([pattern, targets]) => [
      pattern,
      targets.map((target) => resolve(sdkPath, target)),
    ]),
  );
}

/**
 * Parses a `tsconfig.json`.
 *
 * @param text - its text, plain JSON as the writer and the pinned SDKs write it.
 * @returns its compiler options' path mappings.
 */
function readTsconfig(text: string): ICheckTsconfig {
  const parsed: unknown = JSON.parse(text);
  return isCheckTsconfig(parsed) ? parsed : {};
}

/**
 * Says whether a parsed `tsconfig.json` is an object, whose compiler options the check reads.
 *
 * @param value - the parsed file.
 * @returns `true` for an object.
 */
function isCheckTsconfig(value: unknown): value is ICheckTsconfig {
  return typeof value === 'object' && value !== null;
}

/** The `typesVersions` range that applies to every TypeScript version, the one read here. */
const anyTypeScriptVersion = '*';

/**
 * Lists the packages installed at the top of a `node_modules`, a scope's packages by their scoped
 * name (`@modelcontextprotocol/sdk`), in sorted order.
 *
 * @param baselineModules - the baseline toolchain's `node_modules`.
 * @returns each package's name.
 */
function listInstalledPackages(baselineModules: string): string[] {
  if (!existsSync(baselineModules)) {
    return [];
  }
  return (
    readdirSync(baselineModules, { withFileTypes: true })
      // pnpm's isolated layout links each top-level package, so a link counts as a directory.
      .filter(
        (entry) => (entry.isDirectory() || entry.isSymbolicLink()) && !entry.name.startsWith('.'),
      )
      .flatMap(({ name }) =>
        name.startsWith('@')
          ? readdirSync(join(baselineModules, name)).map((scoped) => `${name}/${scoped}`)
          : [name],
      )
      .sort()
  );
}

/**
 * Maps each installed package's `typesVersions` subpath patterns for every TypeScript version
 * (`"*": { "*": ["./dist/esm/*"] }`) to the toolchain, so a subpath import resolves as a
 * `node_modules` lookup resolves it in the baseline's own repository.
 *
 * @param baselineModules - the baseline toolchain's `node_modules`.
 * @returns each `<package>/<pattern>` and its absolute targets.
 * @remarks
 * The catch-all `*` mapping substitutes a plain file path, and TypeScript never reads the package's
 * `typesVersions` for a path-mapped module, so `@modelcontextprotocol/sdk/types.js` did not resolve
 * under AN 0.85.0's own `moduleResolution: node` (its pinned `tsconfig.json`), which a
 * `node_modules` lookup resolves to `dist/esm/types.d.ts` (parity round 5, task ants5). Only the
 * `*` range is read: no package the baselines install declares another.
 */
function buildTypesVersionsPaths(baselineModules: string): Record<string, string[]> {
  return Object.fromEntries(
    listInstalledPackages(baselineModules).flatMap((name) => {
      const manifestPath = join(baselineModules, name, 'package.json');
      if (!existsSync(manifestPath)) {
        return [];
      }
      const patterns = readAnyVersionPatterns(readFileSync(manifestPath, 'utf8'));
      return Object.entries(patterns).map(([pattern, targets]): [string, string[]] => [
        `${name}/${pattern}`,
        targets.map((target) => join(baselineModules, name, target)),
      ]);
    }),
  );
}

/**
 * Reads the `typesVersions` patterns an installed package's `package.json` declares for every
 * TypeScript version.
 *
 * @param text - its text.
 * @returns each pattern and its targets; none when the field is absent or not the documented shape
 *   (an object of string arrays), which TypeScript would not apply either.
 */
function readAnyVersionPatterns(text: string): Record<string, string[]> {
  const parsed: unknown = JSON.parse(text);
  const patterns = isTypesVersionsManifest(parsed)
    ? parsed.typesVersions?.[anyTypeScriptVersion]
    : undefined;
  return typeof patterns === 'object' &&
    patterns !== null &&
    Object.values(patterns).every(
      (targets) => Array.isArray(targets) && targets.every((target) => typeof target === 'string'),
    )
    ? patterns
    : {};
}

/**
 * Says whether a parsed `package.json` is an object, whose `typesVersions` the check reads.
 *
 * @param value - the parsed file.
 * @returns `true` for an object.
 */
function isTypesVersionsManifest(value: unknown): value is ITypesVersionsManifest {
  return typeof value === 'object' && value !== null;
}

/**
 * Lets the check resolve every package the baseline's tests import from the baseline's installed
 * test toolchain (633's carried ruling: a baseline-only devDependency is environment, never a
 * generator difference): a `*` path mapping to its `node_modules` and its `@types`, behind every
 * more specific mapping, which TypeScript tries first.
 *
 * @param files - the writer's check-only configs.
 * @param sdkPath - the SDK the check runs on.
 * @param baselineModules - the baseline toolchain's `node_modules`.
 * @returns the configs, the check tsconfig's paths extended.
 */
export function mapBaselinePackages(
  files: readonly IScratchFile[],
  sdkPath: string,
  baselineModules: string,
): IScratchFile[] {
  return files.map((file) => {
    if (file.path !== checkTsconfigName) {
      return file;
    }
    const checkTsconfig = readTsconfig(file.bytes.toString('utf8'));
    const paths = {
      ...buildTypesVersionsPaths(baselineModules),
      // The SDK's own mappings win over a toolchain package's.
      ...readPathMappings(checkTsconfig, sdkPath),
      '*': [join(baselineModules, '*'), join(baselineModules, '@types', '*')],
    };
    const extended = {
      ...checkTsconfig,
      compilerOptions: { ...checkTsconfig.compilerOptions, paths },
    };
    return {
      path: file.path,
      bytes: Buffer.from(
        `${JSON.stringify(extended, null, 2)}
`,
        'utf8',
      ),
    };
  });
}

/**
 * Builds the TypeScript writer check the parity runner's check 1 compiles a baseline's tests with:
 * the writer's lint step and its check-only configs for the SDK model of the new SDK's inputs, as
 * `diff`'s baseline compile check gets them (M6, `createConfigBuilder` in `diff.wiring.ts`).
 *
 * @param configPath - the config the new SDK was built from.
 * @param specPath - the spec it was built from.
 * @param baselineModules - the `node_modules` of the baseline's test toolchain, installed offline
 *   from its pinned lockfile: each package the configs name, and each the baseline's tests import,
 *   resolves there first; `null` to resolve from stainlex's installation alone.
 * @returns the writer check.
 * @remarks
 * A command that checks a package beside the SDK, such as the MCP server's, is left out
 * (`ITargetCheckCommand.workspace`): it runs in a folder `CheckWorkspaceService` prepares, and checks
 * none of the baseline's tests. The SDK's own compile command, which does, is kept.
 */
export async function createTypescriptWriterCheck(
  configPath: string,
  specPath: string,
  baselineModules: string | null,
): Promise<IParityWriterCheck> {
  const model = await buildModel(configPath, specPath);
  return {
    checkCommands: typeScriptWriter
      .resolveCheckCommands(model)
      .filter(({ step, workspace }) => step === TargetCheckStep.lint && workspace === undefined),
    buildConfigFiles: (sdkPath, configDirectory): readonly IScratchFile[] => {
      const files = typeScriptWriter
        .buildCheckConfigFiles(model, {
          sdkPath,
          configDirectory,
          resolvePackageDirectory: (name) => resolveInstalledPackage(name, baselineModules),
          resolveDependencyOutputPath: (target) => join(sdkPath, '..', target),
        })
        .map(({ path, content }) => ({ path, bytes: Buffer.from(content, 'utf8') }));
      return baselineModules === null
        ? files
        : mapBaselinePackages(files, sdkPath, baselineModules);
    },
  };
}
