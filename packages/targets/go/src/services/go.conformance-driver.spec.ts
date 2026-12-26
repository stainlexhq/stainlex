import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IOutputFile, ToolchainKind } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { buildClientCoreModel } from '../../test/fixture-model.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const { yamlSourceService } = createSourcePositionsModule();
const { modelNamingService } = createSdkModelModule(
  createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
  createConfigModule(yamlSourceService),
);
const toolchain = new ToolchainService(new EnvService());

/**
 * A stand-in source checkout: the repository's Go seed file and an empty module cache, which is what
 * a checkout builds from, so the checkout cases run whether or not this machine seeded its caches.
 */
const checkout = mkdtempSync(join(tmpdir(), 'stainlex-checkout-'));
mkdirSync(join(checkout, '.cache', 'gomod'), { recursive: true });
mkdirSync(join(checkout, 'tools/seeds'), { recursive: true });
cpSync(
  join(repositoryRoot, 'tools/seeds/go-environment.json'),
  join(checkout, 'tools/seeds/go-environment.json'),
);

/**
 * The offline variables every driver compile gets from `tools/seeds/go-environment.json`, in its
 * order: the repo-local module cache and its file proxy, no checksum database, `-mod=mod` and no
 * workspace file.
 */
const offlineEnvironment = [
  { name: 'GOMODCACHE', value: join(checkout, '.cache/gomod') },
  {
    name: 'GOPROXY',
    value: pathToFileURL(join(checkout, '.cache/gomod/cache/download')).href,
  },
  { name: 'GOSUMDB', value: 'off' },
  { name: 'GOFLAGS', value: '-mod=mod' },
  { name: 'GOWORK', value: 'off' },
];

/**
 * Finds one driver file's content.
 *
 * @param files - the driver's files.
 * @param path - the file's path under the fixture root.
 * @returns its content, or an empty string.
 */
function readDriverFile(files: readonly IOutputFile[], path: string): string {
  return files.find((file) => file.path === path)?.content ?? '';
}

describe('GoConformanceDriver (M5 task 461, ON-11)', () => {
  const { goConformanceDriver } = createGoModule(modelNamingService);
  const { goConformanceDriver: checkoutDriver } = createGoModule(
    modelNamingService,
    undefined,
    checkout,
  );
  const driverBinary = process.platform === 'win32' ? 'driver.exe' : 'driver';
  const models = new Map<GoSurface, ISdkModel>();
  const root = mkdtempSync(join(tmpdir(), 'stainlex-go-driver-'));

  /**
   * The client-core model built for a surface.
   *
   * @param surface - the surface.
   * @returns the model `beforeAll` built.
   */
  function requireModel(surface: GoSurface): ISdkModel {
    const model = models.get(surface);
    if (model === undefined) {
      throw new Error(`client-core was not built on ${surface}`);
    }
    return model;
  }

  beforeAll(async () => {
    for (const surface of [GoSurface.v1, GoSurface.v2]) {
      models.set(surface, await buildClientCoreModel(repositoryRoot, surface));
    }
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
    rmSync(checkout, { recursive: true, force: true });
  });

  it('gives a fixture a module path from its name, on a host that never resolves, unless it sets one', () => {
    expect(goConformanceDriver.fixtureOverlayDefault('auth')).toEqual({
      keyPath: ['options', 'go_module_path_override'],
      value: 'stainlex.invalid/fixtures/auth',
      unlessSet: [['module_path'], ['production_repo'], ['options', 'go_module_path_override']],
    });
  });

  it('builds each fixture as v1 and v2, compiled once offline into build/ and run as a built binary', () => {
    expect(goConformanceDriver.buildVariants).toEqual([
      { name: 'v1', targetOptions: {} },
      { name: 'v2', targetOptions: { enable_v2: true } },
    ]);
    expect(goConformanceDriver.runVariants).toEqual(['default']);
    expect(goConformanceDriver.sdkDirectoryName).toBe('sdk-go');
    expect(checkoutDriver.prepareCommands()).toEqual([
      {
        command: 'go',
        toolchain: ToolchainKind.go,
        args: ['-C', 'conformance', 'build', '-trimpath', '-o', `../build/${driverBinary}`, '.'],
        env: [...offlineEnvironment, { name: 'GOTOOLCHAIN', value: 'local' }],
      },
    ]);
    // --offline changes nothing in a checkout, which builds from the seeded caches either way.
    expect(checkoutDriver.prepareCommands(undefined, true)).toEqual(
      checkoutDriver.prepareCommands(),
    );
    expect(goConformanceDriver.runCommand(join('/fixtures', 'client-core'))).toEqual({
      command: join('/fixtures', 'client-core', 'build', driverBinary),
      toolchain: ToolchainKind.builtBinary,
      args: [],
    });
  });

  it('compiles on the Go toolchain the module is given, such as a matrix cell names', () => {
    const { goConformanceDriver: matrixDriver } = createGoModule(
      modelNamingService,
      'go1.22.12',
      checkout,
    );

    expect(matrixDriver.prepareCommands()[0]?.env).toEqual([
      ...offlineEnvironment,
      { name: 'GOTOOLCHAIN', value: 'go1.22.12' },
    ]);
  });

  it('writes a driver module that replaces the SDK with the fixture sdk-go/', () => {
    const files = goConformanceDriver.files(requireModel(GoSurface.v2));

    expect(files.map(({ path }) => path)).toEqual([
      'conformance/go.mod',
      'conformance/main.go',
      'conformance/support.go',
      'conformance/content.go',
      'conformance/calls.go',
    ]);
    expect(readDriverFile(files, 'conformance/go.mod')).toBe(
      'module stainlex.invalid/conformance\n\ngo 1.22\n\nrequire conformance.invalid/acme-go v0.0.0\n\nreplace conformance.invalid/acme-go => ../sdk-go\n',
    );
  });

  it('keeps content.go the same on both surfaces, naming only the option package (task 457)', () => {
    const path = 'conformance/content.go';
    const v1Content = readDriverFile(goConformanceDriver.files(requireModel(GoSurface.v1)), path);

    expect(v1Content).toBe(
      readDriverFile(goConformanceDriver.files(requireModel(GoSurface.v2)), path),
    );
    expect(v1Content).toContain('\t"conformance.invalid/acme-go/option"\n');
    expect(v1Content).not.toContain('stainlex.invalid');
  });

  it.each(['main.go', 'support.go'])(
    'keeps %s the same on both surfaces, importing no surface package',
    (name) => {
      const path = `conformance/${name}`;
      const v1Template = readDriverFile(
        goConformanceDriver.files(requireModel(GoSurface.v1)),
        path,
      );

      expect(v1Template).toBe(
        readDriverFile(goConformanceDriver.files(requireModel(GoSurface.v2)), path),
      );
      // main.go reaches the client only through calls.go's sdkClient alias (M5b task 460).
      expect(v1Template.includes('\tsdk "')).toBe(name !== 'main.go');
      expect(v1Template.includes('\tsdk "conformance.invalid/acme-go"\n')).toBe(name !== 'main.go');
      expect(v1Template).toContain('\t"conformance.invalid/acme-go/option"\n');
      expect(v1Template).not.toContain('packages/param');
      expect(v1Template).not.toContain('stainlex.invalid');
    },
  );

  it('writes v1 calls with the client value, sdk.F fields and RawJSON on the JSON metadata', () => {
    const calls = readDriverFile(
      goConformanceDriver.files(requireModel(GoSurface.v1)),
      'conformance/calls.go',
    );

    expect(calls).toContain('\treturn sdk.NewClient(opts...)\n');
    expect(calls).toContain('\tcase "cards.retrieve":\n');
    expect(calls).toContain('\t\t\tres, err := client.Cards.Get(ctx, arg0, opts...)\n');
    expect(calls).toContain('\t\t\treturn rawResult(res.JSON.RawJSON())\n');
    expect(calls).toContain(
      '\t\tif err := setField(call.Args, "name", true, &body.Name, sdk.F, sdk.Null); err != nil {\n',
    );
    expect(calls).toContain('\t\treturn []option.RequestOption{option.WithAPIKey(text)}, err\n');
    expect(calls).toContain(
      '\t\t\treturn []option.RequestOption{option.WithEnvironmentSandbox()}, nil\n',
    );
    expect(calls).not.toContain('packages/param');
  });

  it('writes v2 calls with the client by address, fields decoded as declared and RawJSON on the model', () => {
    const calls = readDriverFile(
      goConformanceDriver.files(requireModel(GoSurface.v2)),
      'conformance/calls.go',
    );

    expect(calls).toContain('\tclient := sdk.NewClient(opts...)\n\treturn &client\n');
    expect(calls).toContain('\t\t\treturn rawResult(res.RawJSON())\n');
    expect(calls).toContain(
      '\t\tif _, err := decodeArg(call.Args, "name", true, &body.Name); err != nil {\n',
    );
    expect(calls).toContain('\t\t\t\titems = append(items, item.RawJSON())\n');
  });

  it('reaches the client through the sdkClient alias, which client_name renames (M5b task 460)', () => {
    const model = requireModel(GoSurface.v1);
    const renamed: ISdkModel =
      model.goTarget === null
        ? model
        : { ...model, goTarget: { ...model.goTarget, clientName: 'Acme' } };
    const calls = readDriverFile(goConformanceDriver.files(renamed), 'conformance/calls.go');

    expect(calls).toContain('type sdkClient = sdk.Acme\n');
    expect(calls).toContain('\treturn sdk.NewAcme(opts...)\n');
    expect(calls).toContain('func prepareCall(client *sdkClient, call driverCall)');
  });

  it('writes gofmt-canonical files on both surfaces, the same twice (P3)', () => {
    for (const surface of [GoSurface.v1, GoSurface.v2]) {
      const model = requireModel(surface);
      const files = goConformanceDriver.files(model);
      for (const file of files) {
        const path = join(root, surface, file.path);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, file.content);
      }

      expect(goConformanceDriver.files(model)).toEqual(files);
      expect(listUnformattedGoFiles(toolchain, join(root, surface))).toEqual([]);
    }
  });

  it("outside a checkout compiles on the user's Go environment, adding only -mod=mod and GOWORK=off", () => {
    const installedTree = mkdtempSync(join(tmpdir(), 'stainlex-installed-'));
    try {
      const { goConformanceDriver: installedDriver } = createGoModule(
        modelNamingService,
        undefined,
        installedTree,
      );

      expect(installedDriver.prepareCommands()).toEqual([
        {
          command: 'go',
          toolchain: ToolchainKind.go,
          args: ['-C', 'conformance', 'build', '-trimpath', '-o', `../build/${driverBinary}`, '.'],
          env: [
            { name: 'GOFLAGS', value: '-mod=mod', isAppended: true },
            { name: 'GOWORK', value: 'off' },
            { name: 'GOTOOLCHAIN', value: 'local' },
          ],
        },
      ]);
    } finally {
      rmSync(installedTree, { recursive: true, force: true });
    }
  });

  it('builds the way the package does in a checkout that seeded no module cache', () => {
    const partialCheckout = mkdtempSync(join(tmpdir(), 'stainlex-checkout-'));
    mkdirSync(join(partialCheckout, '.cache', 'pyright'), { recursive: true });
    mkdirSync(join(partialCheckout, 'tools/seeds'), { recursive: true });
    cpSync(
      join(repositoryRoot, 'tools/seeds/go-environment.json'),
      join(partialCheckout, 'tools/seeds/go-environment.json'),
    );
    try {
      const { goConformanceDriver: partialDriver } = createGoModule(
        modelNamingService,
        undefined,
        partialCheckout,
      );

      expect(partialDriver.prepareCommands()[0]?.env).toEqual([
        { name: 'GOFLAGS', value: '-mod=mod', isAppended: true },
        { name: 'GOWORK', value: 'off' },
        { name: 'GOTOOLCHAIN', value: 'local' },
      ]);
    } finally {
      rmSync(partialCheckout, { recursive: true, force: true });
    }
  });

  it('outside a checkout under --offline probes the module cache first, with no proxy', () => {
    const installedTree = mkdtempSync(join(tmpdir(), 'stainlex-installed-'));
    try {
      const { goConformanceDriver: installedDriver } = createGoModule(
        modelNamingService,
        undefined,
        installedTree,
      );
      const env = [
        { name: 'GOFLAGS', value: '-mod=mod', isAppended: true },
        { name: 'GOWORK', value: 'off' },
        { name: 'GOPROXY', value: 'off' },
        { name: 'GONOPROXY', value: 'none' },
        { name: 'GOTOOLCHAIN', value: 'local' },
      ];

      expect(installedDriver.prepareCommands(undefined, true)).toEqual([
        {
          command: 'go',
          toolchain: ToolchainKind.go,
          args: ['-C', 'conformance', 'list', '-deps', '.'],
          env,
          cacheMissPattern: /module lookup disabled by GOPROXY=off/u,
        },
        {
          command: 'go',
          toolchain: ToolchainKind.go,
          args: ['-C', 'conformance', 'build', '-trimpath', '-o', `../build/${driverBinary}`, '.'],
          env,
        },
      ]);
    } finally {
      rmSync(installedTree, { recursive: true, force: true });
    }
  });
});
