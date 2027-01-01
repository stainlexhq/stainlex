import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';

import { goGoldenToolchainVersion, type IToolchain } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { ParameterPassing } from '../enums/parameter-passing.enum.js';
import { SurfaceSymbolKind } from '../enums/surface-symbol-kind.enum.js';
import { SurfaceExtractionException } from '../exceptions/surface-extraction.exception.js';
import type { IPublicSurface } from '../interfaces/i-public-surface.js';
import type { ISurfaceSymbol } from '../interfaces/i-surface-symbol.js';
import { GoSurfaceReader } from './go.surface-reader.js';
import { RecordingProcessRunner } from './recording-process-runner.spec-support.js';
import { compareOrdinal } from './surface-type-text.js';
import { goColdBuildTimeoutMs } from '../../../../test/support/go-build-limit.mjs';

const repositoryRoot = join(import.meta.dirname, '..', '..', '..', '..');
const fixtures = join(repositoryRoot, 'test', 'fixtures', 'surface', 'go');
const referenceCache = join(repositoryRoot, 'test', 'reference', '.cache');

/**
 * Checks the `go` on the path is the toolchain the goldens are generated with.
 *
 * @returns the executable's name.
 * @throws Error naming the installed and the pinned version when they differ, or when there is no Go.
 */
function requireGoldenToolchain(): string {
  const found = spawnSync('go', ['env', 'GOVERSION'], { encoding: 'utf8' });
  const version = found.status === 0 ? found.stdout.trim() : 'no go on the PATH';
  if (version !== goGoldenToolchainVersion) {
    throw new Error(
      `The Go goldens need ${goGoldenToolchainVersion}, found: ${version}. Install ${goGoldenToolchainVersion} (setup-go does in CI) and put it on the PATH.`,
    );
  }
  return 'go';
}

const goExecutable = requireGoldenToolchain();
const toolchain: IToolchain = { resolve: () => goExecutable };
const processRunner = new RecordingProcessRunner();
const reader = new GoSurfaceReader(toolchain, processRunner);

/** A pinned SDK's directory in the reference cache, and the name of its committed golden hash. */
interface IPinnedGoSdk {
  cacheDirectory: string;
  golden: string;
}

const hypemanSdk: IPinnedGoSdk = {
  cacheDirectory: 'hypeman-go-0.21.0-source',
  golden: 'hypeman-go-0.21.0',
};
const knockSdk: IPinnedGoSdk = {
  cacheDirectory: 'knock-go-1.5.0-source',
  golden: 'knock-go-1.5.0',
};

/**
 * Finds a pinned SDK's sources in the reference cache.
 *
 * @param sdk - the pinned SDK.
 * @returns the cache directory.
 * @throws Error naming `pnpm reference:fetch` when the sources are not cached: a golden is never skipped.
 */
function requireCachedSdk(sdk: IPinnedGoSdk): string {
  const directory = join(referenceCache, sdk.cacheDirectory);
  if (!existsSync(directory)) {
    throw new Error(
      `${sdk.golden} is not cached at ${directory}. Run pnpm reference:fetch ${sdk.golden} once (it needs the network); the surface reader itself never fetches.`,
    );
  }
  return directory;
}

/**
 * Reads one small fixture SDK.
 *
 * @param fixture - the fixture's directory name.
 * @returns its surface.
 */
async function readFixture(fixture: string): Promise<IPublicSurface> {
  return reader.read(join(fixtures, fixture));
}

/**
 * Finds one symbol of a surface.
 *
 * @param surface - the surface.
 * @param path - the symbol's path.
 * @returns the symbol, or `undefined`.
 */
function symbolAt(surface: IPublicSurface, path: string): ISurfaceSymbol | undefined {
  return surface.symbols.find((symbol) => symbol.path === path);
}

describe('GoSurfaceReader on the pinned reference SDKs', { timeout: goColdBuildTimeoutMs }, () => {
  it.each([knockSdk, hypemanSdk])(
    'the canonical JSON matches the committed golden for $golden',
    async (sdk) => {
      const canonical = await reader.readCanonicalJson(requireCachedSdk(sdk));
      const expected = readFileSync(join(fixtures, `${sdk.golden}.surface.sha256`), 'utf8').trim();

      expect(createHash('sha256').update(canonical).digest('hex')).toBe(expected);
      expect(canonical.endsWith('\n')).toBe(true);
      expect(canonical).not.toContain('\r');
    },
  );

  it('reads real field optionality: v1 required tags, v2 param.Opt with query tags', async () => {
    const knock = await reader.read(requireCachedSdk(knockSdk));
    const hypeman = await reader.read(requireCachedSdk(hypemanSdk));

    expect(symbolAt(knock, 'AudienceAddMembersParamsMember#User')?.isOptional).toBe(false);
    expect(symbolAt(knock, 'AudienceAddMembersParamsMember#Tenant')?.isOptional).toBe(true);
    expect(symbolAt(hypeman, 'InstanceLogsParams#Tail')?.isOptional).toBe(true);
    expect(symbolAt(hypeman, 'InstanceLogsParams#Follow')?.isOptional).toBe(true);
  });

  it('reads a v1 resource field and a v2 sealed interface, runs with GOPROXY=off', async () => {
    const knock = await reader.read(requireCachedSdk(knockSdk));
    const hypeman = await reader.read(requireCachedSdk(hypemanSdk));

    expect(knock.target).toBe('go');
    expect(symbolAt(knock, 'Client#Audiences')).toMatchObject({
      kind: SurfaceSymbolKind.property,
      typeText: '*AudienceService',
    });
    expect(symbolAt(hypeman, 'packages.param.Optional')).toMatchObject({
      kind: SurfaceSymbolKind.interface,
      typeText: 'sealed interface',
    });
    expect(symbolAt(hypeman, 'packages.param')?.kind).toBe(SurfaceSymbolKind.namespace);
    expect(processRunner.requests.at(-1)?.environment.GOPROXY).toBe('off');
    expect(hypeman.symbols.map((symbol) => symbol.path)).not.toContainEqual(
      expect.stringContaining('internal'),
    );
  });
});

describe('GoSurfaceReader on the fixture SDKs', { timeout: goColdBuildTimeoutMs }, () => {
  it('lists symbols in ordinal order, runs `go run` offline and given the SDK directory', async () => {
    const surface = await readFixture('shapes');
    const paths = surface.symbols.map((symbol) => symbol.path);
    const request = processRunner.requests.at(-1);

    expect(paths).toEqual([...paths].sort(compareOrdinal));
    expect(request?.args.slice(0, 2)).toEqual(['run', 'main.go']);
    expect(request?.args.at(-1)).toBe(`${join(fixtures, 'shapes')}${sep}`);
    expect(request?.environment).toMatchObject({ GOPROXY: 'off', GOTOOLCHAIN: 'local' });
  });

  it('reads functions, variadic parameters and methods with their receivers', async () => {
    const surface = await readFixture('shapes');

    expect(symbolAt(surface, 'NewClient')).toMatchObject({
      kind: SurfaceSymbolKind.function,
      typeText: 'func(...string) Client',
      parameters: [
        { name: 'opts', passing: ParameterPassing.rest, typeText: 'string', isOptional: true },
      ],
    });
    expect(symbolAt(surface, 'Client#Execute')).toMatchObject({
      kind: SurfaceSymbolKind.method,
      typeText: '(*) func(string, int, bool) error',
    });
    expect(
      symbolAt(surface, 'Client#Execute')?.parameters.map((parameter) => parameter.name),
    ).toEqual(['ctx', 'retries', 'arg2']);
    expect(symbolAt(surface, 'Client#Version')?.typeText).toBe('func() string');
    expect(symbolAt(surface, 'Map')?.typeText).toBe('[T, U any] func([]T, func(T) U) []U');
  });

  it('reads `interface{}` as `any`, which is the same type, and leaves any other interface and a value as written (F46, T2)', async () => {
    const surface = await readFixture('shapes');
    const describeMember = (path: string): Array<string | string[] | null | undefined> => {
      const symbol = symbolAt(surface, path);
      return [
        symbol?.typeText,
        symbol?.returnTypeText,
        symbol?.parameters.map(({ typeText }) => typeText),
      ];
    };

    expect(describeMember('Spelled#Send')).toEqual([
      '(*) func(any, ...any) (any, error)',
      '(any, error)',
      ['any', 'any'],
    ]);
    for (const member of ['Send', 'Data', 'Meta']) {
      expect(describeMember(`Spelled#${member}`)).toEqual(describeMember(`Named#${member}`));
    }
    expect(symbolAt(surface, 'Spelled#Body')?.typeText).toBe('interface{ Close() }');
    expect(symbolAt(surface, 'Label')?.typeText).toBe('= "interface{}"');
  });

  it('gives a callable its return text, a member its owner, and no symbol type-only or protected', async () => {
    const surface = await readFixture('shapes');

    expect(symbolAt(surface, 'Item')).toMatchObject({ owner: null, returnTypeText: null });
    expect(symbolAt(surface, 'Client#Execute')).toMatchObject({
      returnTypeText: 'error',
      owner: { declaration: 'Client', path: 'Client' },
    });
    expect(symbolAt(surface, 'Client#Version')?.returnTypeText).toBe('string');
    expect(symbolAt(surface, 'ItemService#Get')?.returnTypeText).toBe('(*Item, error)');
    expect(symbolAt(surface, 'NewClient')).toMatchObject({ returnTypeText: 'Client', owner: null });
    expect(symbolAt(surface, 'Item#ID')?.owner).toEqual({ declaration: 'Item', path: 'Item' });
    expect(symbolAt(surface, 'Sealed#Name')?.owner).toEqual({
      declaration: 'Sealed',
      path: 'Sealed',
    });
    expect(surface.symbols.every((symbol) => !symbol.isTypeOnly)).toBe(true);
    expect(surface.symbols.every((symbol) => !symbol.isProtected)).toBe(true);
  });

  it('reads v1 param.Field and v2 param.Opt optionality, with query, header and path tags', async () => {
    const surface = await readFixture('shapes');
    const isOptional = (path: string): boolean | undefined => symbolAt(surface, path)?.isOptional;

    expect(isOptional('V1Params#User')).toBe(false);
    expect(isOptional('V1Params#Tenant')).toBe(true);
    expect(isOptional('V2Params#Name')).toBe(false);
    expect(isOptional('V2Params#Plain')).toBe(false);
    expect(
      ['Follow', 'Tail', 'Limit', 'Trace', 'ID'].map((name) => isOptional(`V2Params#${name}`)),
    ).toEqual([true, true, true, true, true]);
  });

  it('reads the linux/amd64 files as `go build` selects them, on every host', async () => {
    const paths = (await readFixture('shapes')).symbols.map((symbol) => symbol.path);

    expect(paths).toContain('OnlyLinux');
    expect(paths).not.toContain('OnlyWindows');
    expect(paths).not.toContain('NotLinux');
    expect(paths).not.toContain('Same');
  });

  it('reads fields, their json optionality and nil-ability, and embedded types as one field', async () => {
    const surface = await readFixture('shapes');
    const field = (name: string): ISurfaceSymbol | undefined => symbolAt(surface, `Item#${name}`);

    expect(field('ID')).toMatchObject({ isOptional: false, isNullable: false, typeText: 'string' });
    expect(field('Parent')).toMatchObject({
      isOptional: true,
      isNullable: true,
      typeText: '*string',
    });
    expect(field('Tags')).toMatchObject({ isOptional: true, isNullable: true });
    expect(field('Meta')?.isNullable).toBe(true);
    expect(field('Base')?.typeText).toBe('Base');
    expect(field('Extra')?.typeText).toBe('*Extra');
    expect(field('secret')).toBeUndefined();
    expect(symbolAt(surface, 'Item#Kind')).toBeUndefined();
  });

  it('leaves out unexported names, internal and main packages, and methods of unexported types', async () => {
    const paths = (await readFixture('shapes')).symbols.map((symbol) => symbol.path);

    expect(paths.some((path) => /internal|hidden|unexported|Hidden|main/.test(path))).toBe(false);
    expect(paths).toContain('option.WithKey');
    expect(paths).toContain('option');
  });

  it('marks a sealed interface, also through an embedded one, and leaves an open one', async () => {
    const surface = await readFixture('shapes');
    const typeOf = (name: string): string | undefined => symbolAt(surface, name)?.typeText;

    expect(typeOf('Open')).toBe('interface');
    expect(typeOf('Sealed')).toBe('sealed interface');
    expect(typeOf('Wrapped')).toBe('sealed interface{Sealed; fmt.Stringer}');
    expect(typeOf('Number')).toBe('interface{~int | ~float64}');
    expect(symbolAt(surface, 'Sealed#Name')?.kind).toBe(SurfaceSymbolKind.method);
    expect(symbolAt(surface, 'Sealed#isSealed')).toBeUndefined();
  });

  it('reads constants with their values, an iota value with its position, and aliases', async () => {
    const surface = await readFixture('shapes');
    const typeOf = (name: string): string | undefined => symbolAt(surface, name)?.typeText;

    expect(typeOf('ColorRed')).toBe('Color = "red"');
    expect(typeOf('LevelHigh')).toBe('Level = iota [iota=2]');
    expect(typeOf('Version')).toBe('= "1.0"');
    expect(symbolAt(surface, 'Version')?.kind).toBe(SurfaceSymbolKind.constant);
    expect(symbolAt(surface, 'ErrNone')).toMatchObject({
      kind: SurfaceSymbolKind.variable,
      isNullable: true,
      typeText: 'error',
    });
    expect(typeOf('Alias')).toBe('= Item');
    expect(typeOf('Handler')).toBe('func(int, ...string) (string, error)');
    expect(typeOf('List')).toBe('[T any] []T');
  });

  it('gives Breaking/SurfaceUnreadable naming a file that does not parse', async () => {
    const read = readFixture('broken');

    await expect(read).rejects.toBeInstanceOf(SurfaceExtractionException);
    await expect(read).rejects.toThrow(/broken\.go/);
    await expect(read).rejects.toMatchObject({
      diagnosticCode: 'Breaking/SurfaceUnreadable',
      reportedPaths: [join(fixtures, 'broken', 'broken.go'), join(fixtures, 'broken')],
    });
  });

  it.each([
    ['duplicate', /b\.go: Same is declared twice, first in a\.go/],
    ['mismatch', /b\.go: package two in the directory of package one/],
  ])('refuses %s declarations rather than drop one, naming the file', async (fixture, message) => {
    const read = readFixture(fixture);

    await expect(read).rejects.toBeInstanceOf(SurfaceExtractionException);
    await expect(read).rejects.toThrow(message);
  });

  it('rejects a directory that holds no Go package, naming it', async () => {
    await expect(readFixture('empty')).rejects.toThrow(/no Go package/);
    await expect(readFixture('empty')).rejects.toMatchObject({
      reportedPaths: [join(fixtures, 'empty')],
    });
  });
});
