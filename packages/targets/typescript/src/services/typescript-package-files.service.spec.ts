import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  type ISdkModel,
  type IWebhookUnwrapMethodModel,
  type IWebSocketMethodModel,
  PackageManager,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
  WebhookKeyEncoding,
} from '@stainlex/sdk-model';
import { MissingPackageNameException } from '@stainlex/writer-kit';
import { createDefaultEsmPreset } from 'ts-jest';
import { afterAll, describe, expect, it } from 'vitest';

import { buildAcmeFixtureModel } from '../test-support/sdk-pipeline.spec-support.js';
import { sdkDevDependencies } from '../constants/sdk-dev-dependencies.constant.js';
import { sdkJestConfig, sdkJestPresetExpansion } from '../constants/sdk-jest-config.constant.js';
import { readmeCheckTsconfig } from '../constants/readme-check-tsconfig.constant.js';
import { sdkWebSocketDependencies } from '../constants/sdk-web-socket-dependencies.constant.js';
import { sdkWebhookDependencies } from '../constants/sdk-webhook-dependencies.constant.js';
import { FileHeaderService } from './file-header.service.js';
import { TypeScriptExportsMapService } from './typescript-exports-map.service.js';
import { TypeScriptPackageFilesService } from './typescript-package-files.service.js';

interface IParsedPackageJson {
  name: string;
  version: string;
  main: string;
  types: string;
  scripts: Record<string, string>;
  exports: Record<string, unknown>;
  dependencies?: Record<string, string>;
  devDependencies: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, Record<string, boolean>>;
}

/** One run of the written post-process script. */
interface IPostprocessRun {
  /** The package directory the script ran in; its `dist` holds the result. */
  packageDirectory: string;
  /** The script's exit status. */
  status: number | null;
  /** What it printed. */
  output: string;
}

interface IParsedTsconfig {
  compilerOptions: Record<string, string | boolean | string[] | Record<string, string[]>>;
}

const rootPackageJsonPath = fileURLToPath(new URL('../../../../../package.json', import.meta.url));

/** `@stainlex/conformance`'s package.json, which pins `ws` and `@types/ws` for the fixtures (D78, OD-23). */
const conformancePackageJsonPath = fileURLToPath(
  new URL('../../../../conformance/package.json', import.meta.url),
);

/** A stand-in event type: the package files never read it. */
const eventType: TypeReference = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.string,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};

/** A realtime websocket method, written for every target unless `excludedTargets` says otherwise. */
const connectMethod: IWebSocketMethodModel = {
  name: 'connect',
  path: '/realtime',
  clientEvent: eventType,
  serverEvent: eventType,
  clientDiscriminator: 'type',
  serverDiscriminator: 'type',
  query: null,
  description: null,
  summary: null,
  excludedTargets: [],
  cli: { isEnabled: true },
  configKeyPath: 'resources.realtime.methods.connect',
  securityAlternatives: [],
};

/** A webhook-unwrap method; `key` decides whether it verifies. */
const unwrapMethod: IWebhookUnwrapMethodModel = {
  name: 'unwrap',
  event: eventType,
  discriminator: null,
  key: { optionName: 'webhook_secret', encoding: WebhookKeyEncoding.base64 },
  description: null,
  summary: null,
  deprecation: null,
  excludedTargets: [],
  cli: { isEnabled: true },
  configKeyPath: 'resources.webhooks.methods.unwrap',
  eventSpecPointers: ['/webhooks/cardCreated/post'],
};

const model = await buildAcmeFixtureModel();

/**
 * The source paths of an SDK shaped like the acme M1 build: root modules, the `core`, `internal`
 * and `resources` directories, a declaration-only stand-in and a test, which the exports map skips.
 */
const sourcePaths = [
  'src/client.d.ts',
  'src/client.ts',
  'src/core/api-promise.ts',
  'src/core/error.ts',
  'src/index.ts',
  'src/internal/utils/values.ts',
  'src/pagination.ts',
  'src/resources/accounts.ts',
  'src/resources/accounts/cards.ts',
  'src/resources/index.ts',
  'src/version.ts',
  'tests/api-resources/accounts.test.ts',
];

/** A scratch directory for the post-process script's runs. */
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-package-files-'));

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/** Builds the service under test with its real collaborators. */
function createPackageFilesService(): TypeScriptPackageFilesService {
  return new TypeScriptPackageFilesService(
    new FileHeaderService(),
    new TypeScriptExportsMapService(),
  );
}

/**
 * Writes and parses the package.json of a model.
 *
 * @param sdkModel - the SDK model.
 */
function parsePackageJson(sdkModel: ISdkModel): IParsedPackageJson {
  const packageJson = createPackageFilesService()
    .build(sdkModel, sourcePaths)
    .find(({ path }) => path === 'package.json')?.content;
  return JSON.parse(packageJson ?? '{}') as IParsedPackageJson;
}

const files = createPackageFilesService().build(model, sourcePaths);

/**
 * Finds one output file's content by path.
 *
 * @param path - the POSIX path to find.
 */
function contentOf(path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`${path} was not written`);
  }
  return file.content;
}

describe('TypeScriptPackageFilesService', () => {
  it('writes the package files in path order', () => {
    expect(files.map((file) => file.path)).toEqual([
      '.github/workflows/ci.yml',
      'jest.config.ts',
      'package.json',
      'scripts/bootstrap',
      'scripts/build',
      'scripts/build-all',
      'scripts/format',
      'scripts/lint',
      'scripts/mock',
      'scripts/test',
      'scripts/utils/postprocess-files.cjs',
      'tsconfig.build.json',
      'tsconfig.deno.json',
      'tsconfig.dist-src.json',
      'tsconfig.json',
    ]);
  });

  it('a pnpm SDK declines the build scripts its dev dependencies do not need in pnpm-workspace.yaml, where pnpm 11 reads them (OD-73, P8)', () => {
    const pnpmFiles = createPackageFilesService().build(
      { ...model, client: { ...model.client, packageManager: PackageManager.pnpm } },
      sourcePaths,
    );
    const workspace = pnpmFiles.find(({ path }) => path === 'pnpm-workspace.yaml')?.content ?? '';

    expect(workspace).toContain("\nallowBuilds:\n  '@scarf/scarf': false\n");
    expect(workspace).not.toContain('packages:');
    expect(workspace).not.toMatch(/: true$/m);
  });

  it('a yarn or npm SDK writes no pnpm-workspace.yaml', () => {
    for (const packageManager of [PackageManager.yarn, PackageManager.npm]) {
      const otherFiles = createPackageFilesService().build(
        { ...model, client: { ...model.client, packageManager } },
        sourcePaths,
      );
      expect(otherFiles.map(({ path }) => path)).not.toContain('pnpm-workspace.yaml');
    }
  });

  it('package.json name is acme, version 0.1.0-alpha.1, and has no dependencies entries', () => {
    const packageJson = JSON.parse(contentOf('package.json')) as IParsedPackageJson;

    expect(packageJson.name).toBe('acme');
    expect(packageJson.version).toBe('0.1.0-alpha.1');
    expect(packageJson).not.toHaveProperty('dependencies');
    expect(packageJson).not.toHaveProperty('peerDependencies');
    expect(packageJson).not.toHaveProperty('optionalDependencies');
  });

  // A field here could open a package that is private on npm, or take the place of a user's own (R89).
  it('leaves how and from where npm publishes it to the user and bin/publish-npm', () => {
    const packageJson = JSON.parse(contentOf('package.json')) as IParsedPackageJson;

    expect(packageJson).not.toHaveProperty('publishConfig');
    expect(packageJson).not.toHaveProperty('repository');
  });

  it('declares exactly the devDependency versions stainlex runs the SDK with', () => {
    const rootPackageJson = JSON.parse(
      readFileSync(rootPackageJsonPath, 'utf8'),
    ) as IParsedPackageJson;
    const packageJson = JSON.parse(contentOf('package.json')) as IParsedPackageJson;

    expect(Object.keys(packageJson.devDependencies)).toEqual(Object.keys(sdkDevDependencies));
    for (const [name, version] of Object.entries(packageJson.devDependencies)) {
      expect(rootPackageJson.devDependencies[name], name).toBe(version);
    }
  });

  describe('the ws peer (D23, MB-6)', () => {
    /**
     * Gives the acme model's first resource a websocket method.
     *
     * @param method - the method.
     * @param requiresWebSocketDependencies - `settings.require_websocket_dependencies`.
     */
    function withWebSocketMethod(
      method: IWebSocketMethodModel | null,
      requiresWebSocketDependencies: boolean,
    ): ISdkModel {
      const [first, ...rest] = model.resources;
      if (first === undefined) {
        throw new Error('the acme fixture has no resource');
      }
      return {
        ...model,
        client: { ...model.client, requiresWebSocketDependencies },
        resources: [{ ...first, webSocketMethod: method }, ...rest],
      };
    }

    it('an SDK with a websocket method declares ws as an optional peer and ws and @types/ws as devDependencies', () => {
      const packageJson = parsePackageJson(withWebSocketMethod(connectMethod, false));

      expect(packageJson.peerDependencies).toEqual({ ws: '^8.18.0' });
      expect(packageJson.peerDependenciesMeta).toEqual({ ws: { optional: true } });
      expect(packageJson.devDependencies).toEqual({
        ...sdkDevDependencies,
        '@types/ws': '8.18.2',
        ws: '8.22.0',
      });
      expect(packageJson).not.toHaveProperty('dependencies');
    });

    it('with require_websocket_dependencies ws is a non-optional peer', () => {
      const packageJson = parsePackageJson(withWebSocketMethod(connectMethod, true));

      expect(packageJson.peerDependencies).toEqual({ ws: '^8.18.0' });
      expect(packageJson).not.toHaveProperty('peerDependenciesMeta');
    });

    it('an SDK without websocket methods has no ws in package.json, even with require_websocket_dependencies', () => {
      const packageJson = parsePackageJson(withWebSocketMethod(null, true));

      expect(packageJson).not.toHaveProperty('peerDependencies');
      expect(packageJson).not.toHaveProperty('peerDependenciesMeta');
      expect(packageJson.devDependencies).toEqual(sdkDevDependencies);
    });

    it('a websocket method skipped for TypeScript adds no ws', () => {
      const packageJson = parsePackageJson(
        withWebSocketMethod({ ...connectMethod, excludedTargets: ['typescript'] }, false),
      );

      expect(packageJson).not.toHaveProperty('peerDependencies');
      expect(packageJson.devDependencies).toEqual(sdkDevDependencies);
    });

    it('pins ws and @types/ws exactly as @stainlex/conformance and the check toolchain do (OD-23, OD-28)', () => {
      for (const path of [conformancePackageJsonPath, rootPackageJsonPath]) {
        const installingPackageJson = JSON.parse(readFileSync(path, 'utf8')) as IParsedPackageJson;

        for (const [name, version] of Object.entries(sdkWebSocketDependencies)) {
          expect(installingPackageJson.devDependencies[name], `${name} in ${path}`).toBe(version);
        }
      }
    });

    it('the check tsconfig of a websocket SDK also finds the ws types (OD-28)', () => {
      const checkFiles = createPackageFilesService().buildCheckConfigFiles(
        withWebSocketMethod(connectMethod, false),
        {
          sdkPath: join(tmpdir(), 'acme sdk'),
          configDirectory: join(tmpdir(), 'acme check'),
          resolvePackageDirectory: (packageName) => join(tmpdir(), 'toolchain', packageName),
          resolveDependencyOutputPath: (target) => join(tmpdir(), target),
        },
      );
      const tsconfig = checkFiles.find(({ path }) => path === 'tsconfig.json')?.content ?? '{}';

      expect(JSON.parse(tsconfig)).toMatchObject({
        compilerOptions: {
          typeRoots: [join(tmpdir(), 'toolchain', '@types')],
          types: ['jest', 'node', 'ws'],
        },
      });
    });
  });

  describe('the standardwebhooks dependency (F17, F21)', () => {
    /**
     * Gives the acme model's first resource some webhook-unwrap methods.
     *
     * @param methods - the methods.
     */
    function withWebhookMethods(methods: readonly IWebhookUnwrapMethodModel[]): ISdkModel {
      const [first, ...rest] = model.resources;
      if (first === undefined) {
        throw new Error('the acme fixture has no resource');
      }
      return { ...model, resources: [{ ...first, webhookUnwrapMethods: methods }, ...rest] };
    }

    /**
     * Writes the package.json of an SDK whose first resource, which holds the methods, TypeScript
     * leaves out.
     *
     * @param methods - the resource's webhook-unwrap methods.
     */
    function withExcludedResource(
      methods: readonly IWebhookUnwrapMethodModel[],
    ): IParsedPackageJson {
      const sdkModel = withWebhookMethods(methods);
      const [first, ...rest] = sdkModel.resources;
      if (first === undefined) {
        throw new Error('the acme fixture has no resource');
      }
      return parsePackageJson({
        ...sdkModel,
        resources: [{ ...first, excludedTargets: ['typescript'] }, ...rest],
      });
    }

    it('an SDK without a verified method has no dependencies', () => {
      const unverified = parsePackageJson(withWebhookMethods([{ ...unwrapMethod, key: null }]));
      const skipped = parsePackageJson(
        withWebhookMethods([{ ...unwrapMethod, excludedTargets: ['typescript'] }]),
      );

      expect(unverified).not.toHaveProperty('dependencies');
      expect(skipped).not.toHaveProperty('dependencies');
      expect(withExcludedResource([unwrapMethod])).not.toHaveProperty('dependencies');
      expect(createPackageFilesService().build(withWebhookMethods([]), sourcePaths)).toEqual(files);
    });

    it("with one, dependencies is {standardwebhooks: '^1.0.0'}, before devDependencies", () => {
      const packageJson = parsePackageJson(withWebhookMethods([unwrapMethod]));

      expect(packageJson.dependencies).toEqual({ standardwebhooks: '^1.0.0' });
      expect(packageJson.devDependencies).toEqual(sdkDevDependencies);
      expect(Object.keys(packageJson).indexOf('dependencies')).toBe(
        Object.keys(packageJson).indexOf('devDependencies') - 1,
      );
    });

    it('the exact pins @stainlex/conformance and the check toolchain install satisfy the range (OD-23, OD-28)', () => {
      for (const path of [conformancePackageJsonPath, rootPackageJsonPath]) {
        const installingPackageJson = JSON.parse(readFileSync(path, 'utf8')) as IParsedPackageJson;

        for (const [name, range] of Object.entries(sdkWebhookDependencies)) {
          const [major] = range.replace('^', '').split('.');
          expect(installingPackageJson.devDependencies[name], `${name} in ${path}`).toBe('1.1.1');
          expect(installingPackageJson.devDependencies[name]?.split('.')[0]).toBe(major);
        }
      }
    });

    it('the check configs map standardwebhooks to the toolchain for tsc and Jest', () => {
      const sdkPath = join(tmpdir(), 'acme sdk');
      const toolchain = join(tmpdir(), 'toolchain');
      const checkFiles = createPackageFilesService().buildCheckConfigFiles(
        withWebhookMethods([unwrapMethod]),
        {
          sdkPath,
          configDirectory: join(tmpdir(), 'acme check'),
          resolvePackageDirectory: (packageName) => join(toolchain, packageName),
          resolveDependencyOutputPath: (target) => join(tmpdir(), target),
        },
      );
      const readCheckFile = (path: string): IParsedTsconfig =>
        JSON.parse(
          checkFiles.find((file) => file.path === path)?.content ?? '{}',
        ) as IParsedTsconfig;

      expect(readCheckFile('tsconfig.json')).toMatchObject({
        compilerOptions: {
          paths: {
            'acme/*': [`${join(sdkPath, 'src')}/*`],
            acme: [`${join(sdkPath, 'src')}/index.ts`],
            standardwebhooks: [join(toolchain, 'standardwebhooks')],
          },
        },
      });
      expect(readCheckFile('jest.config.json')).toMatchObject({
        moduleNameMapper: { '^standardwebhooks$': join(toolchain, 'standardwebhooks') },
      });
    });
  });

  it('runs the test scripts through bash, because the file writer cannot set an executable bit', () => {
    const { scripts } = JSON.parse(contentOf('package.json')) as IParsedPackageJson;

    expect(scripts.test).toBe('bash ./scripts/test');
    expect(scripts.mock).toBe('bash ./scripts/mock');
    expect(scripts.lint).toBe('bash ./scripts/lint');
  });

  it('tsconfig.json suits the writer output: not ES5, no isolatedModules, no verbatimModuleSyntax', () => {
    const { compilerOptions } = JSON.parse(contentOf('tsconfig.json')) as IParsedTsconfig;

    expect(compilerOptions.target).toBe('es2020');
    expect(compilerOptions.isolatedModules).toBe(false);
    expect(compilerOptions).not.toHaveProperty('verbatimModuleSyntax');
    expect(compilerOptions).not.toHaveProperty('types');
    expect(compilerOptions.paths).toEqual({ 'acme/*': ['./src/*'], acme: ['./src/index.ts'] });
  });

  it('jest.config.ts maps the package name to src and ignores scripts', () => {
    const jestConfig = contentOf('jest.config.ts');

    expect(jestConfig).toContain("'^acme$': '<rootDir>/src/index.ts'");
    expect(jestConfig).toContain("'^acme/(.*)$': '<rootDir>/src/$1'");
    expect(jestConfig).toContain("preset: 'ts-jest/presets/default-esm'");
    expect(jestConfig).toContain("'<rootDir>/scripts/'");
  });

  it('jest.config.ts escapes a scoped, dotted package name in its module mapper', () => {
    const scopedModel = {
      ...model,
      targetPackages: [
        {
          target: 'typescript',
          packageName: '@acme/sdk.node',
          directory: '.',
          releaseAssetPattern: null,
          registries: [],
        },
      ],
    };
    const scopedFiles = createPackageFilesService().build(scopedModel, sourcePaths);
    const jestConfig = scopedFiles.find((file) => file.path === 'jest.config.ts')?.content;

    expect(jestConfig).toContain("'^@acme/sdk\\\\.node$': '<rootDir>/src/index.ts'");
  });

  it('scripts/test skips the mock when TEST_API_BASE_URL is set and scripts/mock serves Prism on 127.0.0.1:4010', () => {
    const testScript = contentOf('scripts/test');
    const mockScript = contentOf('scripts/mock');

    expect(testScript).toContain('is_overriding_api_base_url');
    expect(testScript).toContain('[ -n "$TEST_API_BASE_URL" ]');
    expect(testScript).toContain('./node_modules/.bin/jest "$@"');
    expect(mockScript).toContain('HOST="127.0.0.1"');
    expect(mockScript).toContain('PORT="4010"');
  });

  it('scripts/mock serves the bundled scripts/mock-spec.json by default and never fetches anything', () => {
    const mockScript = contentOf('scripts/mock');

    expect(mockScript).toContain('SPEC="scripts/mock-spec.json"');
    expect(mockScript).toContain("require.resolve('@stoplight/prism-cli/dist/index.js')");
    expect(mockScript).not.toMatch(/npm exec|npx|openapi_spec_url|curl|http:\/\/(?!127\.0\.0\.1)/);
    expect(sdkDevDependencies['@stoplight/prism-cli']).toBe('5.16.0');
  });

  it('scripts/mock starts Prism with node and records its PID, so scripts/test can stop exactly that process', () => {
    const mockScript = contentOf('scripts/mock');

    expect(mockScript).toContain('node "$PRISM_BIN" mock "$SPEC"');
    expect(mockScript).toContain('echo $! > "$PID_FILE"');
    // One process whatever NODE_ENV says, so the recorded PID is the one holding the port.
    expect(mockScript.match(/ --multiprocess=false/g)).toHaveLength(2);
    expect(mockScript).toContain('kill -0');
  });

  it('scripts/test stops the mock by the recorded PID and does not need lsof', () => {
    const testScript = contentOf('scripts/test');

    expect(testScript).toContain('kill "$(cat .prism.pid)"');
    expect(testScript).toContain('trap stop_mock EXIT');
    expect(testScript).not.toContain('lsof');
  });

  it('writes the scripts as LF bash with no template placeholder left in them', () => {
    for (const path of ['scripts/test', 'scripts/mock']) {
      const script = contentOf(path);

      expect(script.startsWith('#!/usr/bin/env bash\n')).toBe(true);
      expect(script).not.toContain('\r');
      expect(script).not.toContain('undefined');
    }
  });

  describe('buildCheckConfigFiles', () => {
    const sdkPath = join(tmpdir(), 'acme sdk');
    const configDirectory = join(tmpdir(), 'acme check');
    const installed = new Map([
      ['ts-jest', join(tmpdir(), 'toolchain', 'ts-jest')],
      ['@types/jest', join(tmpdir(), 'toolchain', '@types', 'jest')],
      ['@types/node', join(tmpdir(), 'toolchain', '@types', 'node')],
    ]);
    const checkFiles = createPackageFilesService().buildCheckConfigFiles(model, {
      sdkPath,
      configDirectory,
      resolvePackageDirectory: (packageName) => installed.get(packageName) ?? '',
      resolveDependencyOutputPath: (target) => join(tmpdir(), target),
    });

    /**
     * Parses one check config file.
     *
     * @param path - the file's path in the config directory.
     */
    function parseCheckFile(path: string): unknown {
      const content = checkFiles.find((candidate) => candidate.path === path)?.content ?? '{}';
      return JSON.parse(content);
    }

    it('writes jest.config.json and tsconfig.json, names Jest and tsc find on their own, and the README check tsconfig', () => {
      expect(checkFiles.map((file) => file.path)).toEqual([
        'jest.config.json',
        'tsconfig.json',
        'tsconfig.readme.json',
      ]);
    });

    it('checks the README units under the check tsconfig, as ES modules so top-level await compiles (Gate TS-6, OD-61)', () => {
      expect(parseCheckFile('tsconfig.readme.json')).toEqual({
        extends: './tsconfig.json',
        compilerOptions: { module: 'es2022' },
        include: ['readme/*.ts'],
      });
      expect(checkFiles.map(({ path }) => `./${path}`)).toContain(readmeCheckTsconfig.extends);
    });

    it("extends the SDK's tsconfig and adds only where its @types devDependencies live", () => {
      expect(parseCheckFile('tsconfig.json')).toEqual({
        extends: join(sdkPath, 'tsconfig.json'),
        compilerOptions: {
          typeRoots: [join(tmpdir(), 'toolchain', '@types')],
          types: ['jest', 'node'],
        },
      });
    });

    it("is the SDK's Jest config with its preset written out and ts-jest found by path", () => {
      expect(parseCheckFile('jest.config.json')).toEqual({
        rootDir: sdkPath,
        testEnvironment: 'node',
        extensionsToTreatAsEsm: ['.ts', '.tsx', '.mts'],
        transform: {
          '^.+\\.m?tsx?$': [
            installed.get('ts-jest'),
            { useESM: true, tsconfig: join(configDirectory, 'tsconfig.json') },
          ],
        },
        moduleNameMapper: {
          '^acme$': '<rootDir>/src/index.ts',
          '^acme/(.*)$': '<rootDir>/src/$1',
        },
        modulePathIgnorePatterns: ['<rootDir>/dist/'],
        testPathIgnorePatterns: ['/node_modules/', '<rootDir>/scripts/'],
      });
    });

    it("writes out exactly what ts-jest's default ESM preset holds", () => {
      const preset = createDefaultEsmPreset();

      expect(preset.extensionsToTreatAsEsm).toEqual(sdkJestPresetExpansion.extensionsToTreatAsEsm);
      expect(preset.transform).toEqual({
        [sdkJestPresetExpansion.transformPattern]: [
          'ts-jest',
          sdkJestPresetExpansion.transformOptions,
        ],
      });
      expect(contentOf('jest.config.ts')).toContain(`preset: '${sdkJestConfig.preset}'`);
    });
  });

  it('fails clearly when the SDK model names no package for the typescript target', () => {
    const nameless = { ...model, targetPackages: [] };

    expect(() => createPackageFilesService().build(nameless, sourcePaths)).toThrow(
      MissingPackageNameException,
    );
  });
});

describe('TypeScriptPackageFilesService: the dual ESM and CommonJS build (F21 acceptance 2, TS-5)', () => {
  /**
   * Writes files below a directory.
   *
   * @param directory - the directory.
   * @param contents - each file's content, by its POSIX path relative to the directory.
   */
  function writeTree(directory: string, contents: Readonly<Record<string, string>>): void {
    for (const [path, content] of Object.entries(contents)) {
      mkdirSync(dirname(join(directory, path)), { recursive: true });
      writeFileSync(join(directory, path), content);
    }
  }

  /**
   * Runs the written post-process script over an ESNext build.
   *
   * @param buildFiles - the ESNext build's files, by path.
   * @returns the package directory, whose `dist` holds the result, and how the script exited.
   */
  function runPostprocess(buildFiles: Readonly<Record<string, string>>): IPostprocessRun {
    const packageDirectory = mkdtempSync(join(temporaryDirectory, 'sdk-'));
    writeTree(packageDirectory, {
      'scripts/utils/postprocess-files.cjs': contentOf('scripts/utils/postprocess-files.cjs'),
    });
    writeTree(join(packageDirectory, 'dist-esm'), buildFiles);
    const run = spawnSync(
      process.execPath,
      ['scripts/utils/postprocess-files.cjs', 'dist-esm', 'dist'],
      { cwd: packageDirectory, encoding: 'utf8' },
    );
    return { packageDirectory, status: run.status, output: `${run.stdout}${run.stderr}` };
  }

  it("package.json exports '.' as AN does: a nested require condition, then types and default, with no import", () => {
    const packageJson = JSON.parse(contentOf('package.json')) as IParsedPackageJson;

    expect(packageJson.exports['.']).toEqual({
      require: { types: './dist/index.d.ts', default: './dist/index.js' },
      types: './dist/index.d.mts',
      default: './dist/index.mjs',
    });
    expect(Object.keys(packageJson.exports['.'] as object)).toEqual([
      'require',
      'types',
      'default',
    ]);
    expect(packageJson.main).toBe('dist/index.js');
    expect(packageJson.types).toBe('dist/index.d.ts');
  });

  it('exports each root module and each directory but internal, in the order AN writes them (AN-M2c 6)', () => {
    const packageJson = JSON.parse(contentOf('package.json')) as IParsedPackageJson;
    const moduleEntries = (name: string): Record<string, unknown> => ({
      [`./${name}`]: { import: `./dist/${name}.mjs`, require: `./dist/${name}.js` },
      [`./${name}.js`]: { default: `./dist/${name}.js` },
      [`./${name}.mjs`]: { default: `./dist/${name}.mjs` },
    });
    const directoryEntries = (name: string): Record<string, unknown> => ({
      [`./${name}/*.mjs`]: { default: `./dist/${name}/*.mjs` },
      [`./${name}/*.js`]: { default: `./dist/${name}/*.js` },
      [`./${name}/*`]: { import: `./dist/${name}/*.mjs`, require: `./dist/${name}/*.js` },
    });
    const expected = {
      '.': packageJson.exports['.'],
      ...moduleEntries('client'),
      ...directoryEntries('core'),
      ...moduleEntries('index'),
      ...moduleEntries('pagination'),
      ...directoryEntries('resources'),
      ...moduleEntries('version'),
    };

    expect(packageJson.exports).toEqual(expected);
    expect(Object.keys(packageJson.exports)).toEqual(Object.keys(expected));
    expect(Object.keys(packageJson).at(-1)).toBe('exports');
  });

  it('a directory with no TypeScript module, only declarations or other files, gets no keys', () => {
    const packageJson = JSON.parse(
      createPackageFilesService()
        .build(model, [
          'src/index.ts',
          'src/assets/logo.svg',
          'src/types/globals.d.ts',
          'src/core/error.ts',
        ])
        .find(({ path }) => path === 'package.json')?.content ?? '{}',
    ) as IParsedPackageJson;

    expect(Object.keys(packageJson.exports)).toEqual([
      '.',
      './core/*.mjs',
      './core/*.js',
      './core/*',
      './index',
      './index.js',
      './index.mjs',
    ]);
  });

  it('a directory sorts before the module of the same name, and client-base before client, as a directory listing does', () => {
    const packageJson = JSON.parse(
      createPackageFilesService()
        .build(model, [
          'src/resources.ts',
          'src/resources/cards.ts',
          'src/client.ts',
          'src/client-base.ts',
        ])
        .find(({ path }) => path === 'package.json')?.content ?? '{}',
    ) as IParsedPackageJson;

    expect(Object.keys(packageJson.exports)).toEqual([
      '.',
      './client-base',
      './client-base.js',
      './client-base.mjs',
      './client',
      './client.js',
      './client.mjs',
      './resources/*.mjs',
      './resources/*.js',
      './resources/*',
      './resources',
      './resources.js',
      './resources.mjs',
    ]);
  });

  it('scripts.build runs scripts/build-all, which runs scripts/build: two tsc passes, the post-process, then a require and an import', () => {
    const { scripts } = JSON.parse(contentOf('package.json')) as IParsedPackageJson;
    const buildScript = contentOf('scripts/build');

    expect(scripts.build).toBe('bash ./scripts/build-all');
    expect(contentOf('scripts/build-all')).toContain('bash ./scripts/build');
    expect(buildScript).toContain('./node_modules/.bin/tsc -p tsconfig.build.json\n');
    expect(buildScript).toContain('--module esnext --outDir dist-esm');
    expect(buildScript).toContain('node scripts/utils/postprocess-files.cjs dist-esm dist');
    expect(buildScript).toContain(`node -e 'require(require("./package.json").name)'`);
    expect(buildScript).toContain(`node -e 'import(require("./package.json").name)'`);
    expect(buildScript).not.toContain('tsc-multi');
  });

  it("postprocess rewrites './core/error' to './core/error.mjs' in an .mjs file", () => {
    const { packageDirectory, status, output } = runPostprocess({
      'index.js': "export * from './core/error';\nexport { Cards } from './resources';\n",
      'index.d.ts': "export * from './core/error';\nexport type E = import('./core/error').E;\n",
      'core/error.js': "import { thing } from '../resources/index';\nexport class E {}\n",
      'core/error.d.ts': 'export declare class E {}\n',
      'resources/index.js': 'export class Cards {}\n',
      'resources/index.d.ts': 'export declare class Cards {}\n',
    });
    const readDist = (path: string): string =>
      readFileSync(join(packageDirectory, 'dist', path), 'utf8');

    expect(output).toBe('');
    expect(status).toBe(0);
    expect(readDist('index.mjs')).toBe(
      "export * from './core/error.mjs';\nexport { Cards } from './resources/index.mjs';\n",
    );
    expect(readDist('index.d.mts')).toBe(
      "export * from './core/error.mjs';\nexport type E = import('./core/error.mjs').E;\n",
    );
    expect(readDist('core/error.mjs')).toContain("from '../resources/index.mjs'");
    expect(readDist('resources/index.d.mts')).toBe('export declare class Cards {}\n');
  });

  it('postprocess leaves a specifier in a comment line alone, so a doc example never fails the build', () => {
    const code = [
      '/**',
      " * import { Cards } from './not-a-module';",
      ' */',
      "// export * from './nor-this';",
      "export * from './core/error';",
      '',
    ].join('\n');
    const { packageDirectory, status, output } = runPostprocess({
      'index.js': code,
      'core/error.js': 'export class E {}\n',
    });

    expect(output).toBe('');
    expect(status).toBe(0);
    expect(readFileSync(join(packageDirectory, 'dist/index.mjs'), 'utf8')).toBe(
      code.replace("'./core/error'", "'./core/error.mjs'"),
    );
  });

  it('postprocess fails, naming the file, on a relative specifier that resolves to no file', () => {
    const { status, output } = runPostprocess({ 'index.js': "export * from './missing';\n" });

    expect(status).not.toBe(0);
    expect(output).toContain("'./missing'");
  });

  it('tsconfig.dist-src.json is the editor config AN publishes beside its sources (AN-M2c 5, 7)', () => {
    expect(JSON.parse(contentOf('tsconfig.dist-src.json'))).toEqual({
      include: ['index.ts'],
      compilerOptions: {
        target: 'ES2015',
        lib: ['DOM', 'DOM.Iterable', 'ES2018'],
        moduleResolution: 'node',
      },
    });
  });

  it('tsconfig.deno.json extends the SDK tsconfig over dist-deno and emits nothing (AN-M2c 5)', () => {
    expect(JSON.parse(contentOf('tsconfig.deno.json'))).toEqual({
      extends: './tsconfig.json',
      include: ['dist-deno'],
      exclude: [],
      compilerOptions: { rootDir: './dist-deno', lib: ['es2020', 'DOM'], noEmit: true },
    });
  });
});
