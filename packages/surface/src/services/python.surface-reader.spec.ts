import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IToolchain } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { ParameterPassing } from '../enums/parameter-passing.enum.js';
import { SurfaceChangeKind } from '../enums/surface-change-kind.enum.js';
import { SurfaceSymbolKind } from '../enums/surface-symbol-kind.enum.js';
import { SurfaceExtractionException } from '../exceptions/surface-extraction.exception.js';
import type { IPublicSurface } from '../interfaces/i-public-surface.js';
import type { ISurfaceSymbol } from '../interfaces/i-surface-symbol.js';
import { pythonGoldenInterpreterVersion } from '../constants/python-golden-interpreter.constant.js';
import { PythonSurfaceReader } from './python.surface-reader.js';
import { SurfaceDiffService } from './surface-diff.service.js';
import { RecordingProcessRunner } from './recording-process-runner.spec-support.js';
import { compareOrdinal } from './surface-type-text.js';

const repositoryRoot = join(import.meta.dirname, '..', '..', '..', '..');
const fixtures = join(repositoryRoot, 'test', 'fixtures', 'surface', 'python');
const referenceCache = join(repositoryRoot, 'test', 'reference', '.cache');

/**
 * Finds the uv-managed CPython the goldens are generated with, standing in for the toolchain seam.
 *
 * @returns the interpreter's path.
 * @throws Error naming the uv command when that Python is not installed.
 */
function findGoldenInterpreter(): string {
  const command = `uv python find ${pythonGoldenInterpreterVersion} --offline`;
  const found = spawnSync('uv', command.split(' ').slice(1), { encoding: 'utf8' });
  if (found.status !== 0) {
    throw new Error(
      `CPython ${pythonGoldenInterpreterVersion} is not installed. Run \`uv python install ${pythonGoldenInterpreterVersion}\` once (it needs the network); \`${command}\` must find it.`,
    );
  }
  return found.stdout.trim();
}

const pythonExecutable = findGoldenInterpreter();

const toolchain: IToolchain = { resolve: () => pythonExecutable };
const processRunner = new RecordingProcessRunner();
const reader = new PythonSurfaceReader(toolchain, processRunner);

/** A pinned SDK's directory in the reference cache, and the name of its committed golden hash. */
interface IPinnedPythonSdk {
  cacheDirectory: string;
  golden: string;
}

const anthropicSdk: IPinnedPythonSdk = {
  cacheDirectory: 'anthropic-sdk-python-0.90.0-source',
  golden: 'anthropic-sdk-python-0.90.0',
};

const pinnedSdks: IPinnedPythonSdk[] = [
  anthropicSdk,
  { cacheDirectory: 'isaacus-python-12b6674c-source', golden: 'isaacus-python-12b6674c' },
];

/**
 * Finds a pinned SDK's sources in the reference cache.
 *
 * @param sdk - the pinned SDK.
 * @returns the cache directory.
 * @throws Error naming `pnpm reference:fetch` when the sources are not cached: a golden is never skipped.
 */
function requireCachedSdk(sdk: IPinnedPythonSdk): string {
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

describe('PythonSurfaceReader on the pinned reference SDKs', () => {
  it('reads Anthropic.messages.create with keyword parameters', async () => {
    const surface = await reader.read(requireCachedSdk(anthropicSdk));
    const create = surface.symbols.find((symbol) => symbol.path === 'Anthropic.messages.create');

    expect(surface.target).toBe('python');
    expect(create?.kind).toBe(SurfaceSymbolKind.method);
    expect(create?.parameters.find((parameter) => parameter.name === 'max_tokens')).toEqual({
      name: 'max_tokens',
      passing: ParameterPassing.keyword,
      typeText: 'int',
      isOptional: false,
    });
    expect(create?.parameters.find((parameter) => parameter.name === 'stream')?.isOptional).toBe(
      true,
    );
    expect(create?.parameters.every((p) => p.passing === ParameterPassing.keyword)).toBe(true);
  });

  it.each(pinnedSdks)(
    'the canonical JSON matches the committed golden for $golden',
    async (sdk) => {
      const { golden } = sdk;
      const canonical = await reader.readCanonicalJson(requireCachedSdk(sdk));
      const expected = readFileSync(join(fixtures, `${golden}.surface.sha256`), 'utf8').trim();

      expect(createHash('sha256').update(canonical).digest('hex')).toBe(expected);
      expect(canonical.endsWith('\n')).toBe(true);
      expect(canonical).not.toContain('\r');
    },
  );
});

describe('PythonSurfaceReader on the fixture SDKs', () => {
  it('lists symbols in ordinal order and runs Python isolated, given the SDK directory', async () => {
    const surface = await readFixture('shapes');
    const paths = surface.symbols.map((symbol) => symbol.path);

    expect(paths).toEqual([...paths].sort(compareOrdinal));
    const request = processRunner.requests.at(-1);
    expect(request?.args.slice(0, 1)).toEqual(['-I']);
    expect(request?.args.at(-1)).toBe(join(fixtures, 'shapes'));
    expect(request?.isEnvironmentIsolated).toBe(true);
  });

  it('merges overloads by keyword and keeps keyword-only after `*`', async () => {
    const surface = await readFixture('shapes');
    const create = surface.symbols.find((symbol) => symbol.path === 'DemoClient.items.create');
    const helper = surface.symbols.find((symbol) => symbol.path === 'helper');

    expect(create?.parameters).toEqual([
      { name: 'name', passing: ParameterPassing.keyword, typeText: 'str', isOptional: false },
      {
        name: 'stream',
        passing: ParameterPassing.keyword,
        typeText: 'Literal[False]',
        isOptional: true,
      },
      { name: 'retries', passing: ParameterPassing.keyword, typeText: 'int', isOptional: true },
    ]);
    expect(create?.typeText).toBe(
      '((*, name: str, stream: Literal[False] = ...) -> Message) & ' +
        '((*, name: str, stream: Literal[True], retries: int) -> Iterator[Message])',
    );
    expect(helper?.typeText).toBe('(value: int, /, scale: float = ..., *, label: str) -> str');
    expect(helper?.parameters).toEqual([
      { name: 'value', passing: ParameterPassing.positional, typeText: 'int', isOptional: false },
      { name: 'scale', passing: ParameterPassing.keyword, typeText: 'float', isOptional: true },
      { name: 'label', passing: ParameterPassing.keyword, typeText: 'str', isOptional: false },
    ]);
  });

  it('reads rest parameters, `async` and a nullable return', async () => {
    const surface = await readFixture('shapes');
    const get = surface.symbols.find((symbol) => symbol.path === 'DemoClient.items.get');
    const stream = surface.symbols.find((symbol) => symbol.path === 'DemoClient.items.stream');

    expect(get?.parameters.map((parameter) => [parameter.name, parameter.passing])).toEqual([
      ['item_id', ParameterPassing.positional],
      ['expand', ParameterPassing.keyword],
      ['extras', ParameterPassing.rest],
      ['options', ParameterPassing.rest],
    ]);
    expect(get?.typeText).toContain('-> Message | None');
    expect(stream?.typeText).toBe('async (name: str) -> None');
  });

  it('reads TypedDict Required and NotRequired, and Pydantic fields with their defaults', async () => {
    const surface = await readFixture('shapes');
    const optionalityOf = (path: string): boolean | undefined =>
      surface.symbols.find((symbol) => symbol.path === path)?.isOptional;

    expect(optionalityOf('Params#name')).toBe(false);
    expect(optionalityOf('Params#limit')).toBe(true);
    expect(optionalityOf('Params#cursor')).toBe(true);
    expect(optionalityOf('Message#id')).toBe(false);
    expect(optionalityOf('Message#parent')).toBe(true);
    expect(optionalityOf('Message#tags')).toBe(true);
    expect(optionalityOf('Message#title')).toBe(false);
    expect(surface.symbols.find((symbol) => symbol.path === 'Message#parent')).toMatchObject({
      typeText: 'str | None',
      isNullable: true,
    });
  });

  it('reads Literal members, sorted, and enum members', async () => {
    const surface = await readFixture('shapes');
    const typeOf = (path: string): string | undefined =>
      surface.symbols.find((symbol) => symbol.path === path)?.typeText;

    expect(typeOf('Message#role')).toBe('Literal["assistant", "user"]');
    expect(typeOf('Color.RED')).toBe('"red"');
    expect(surface.symbols.find((symbol) => symbol.path === 'Color')?.kind).toBe(
      SurfaceSymbolKind.enum,
    );
  });

  it('includes inherited members and leaves out a name `__all__` does not list', async () => {
    const paths = (await readFixture('shapes')).symbols.map((symbol) => symbol.path);

    expect(paths).toContain('Message#created_at');
    expect(paths).not.toContain('not_exported');
    expect(paths).not.toContain('_private');
    expect(paths).not.toContain('DemoClient._internal');
  });

  it('follows a resource declared as an annotated attribute, nested ones too, but no field of a model (F46, T5)', async () => {
    const surface = await readFixture('annotated-resources');

    expect(surface.symbols.map(({ path }) => path)).toEqual([
      'DemoClient',
      'DemoClient#orders',
      'DemoClient#region',
      'DemoClient.constructor',
      'DemoClient.orders.items.list',
      'DemoClient.orders.retrieve',
      'Message',
      'Message#author',
    ]);
  });

  it('lists a declaration once: members under its own name, aliases as symbols', async () => {
    const paths = (await readFixture('shapes')).symbols.map((symbol) => symbol.path);

    expect(paths).toEqual(
      expect.arrayContaining(['Client', 'DemoClient', 'Msg', 'models.Message']),
    );
    expect(paths).toContain('Message#id');
    expect(paths.filter((path) => path.endsWith('#id'))).toEqual(['Message#id']);
    expect(paths.some((path) => path.startsWith('Client#') || path.startsWith('Msg#'))).toBe(false);
    expect(paths.filter((path) => path.startsWith('DemoClient'))).toContain('DemoClient.items.get');
  });

  it('follows every public name of an `__init__.py` with no `__all__`, but no outside import', async () => {
    const paths = (await readFixture('no-all')).symbols.map((symbol) => symbol.path);

    expect(paths).toEqual(['Thing', 'Thing#grow', 'Thing#size', 'make']);
  });

  it('gives Breaking/SurfaceUnreadable naming a file that does not parse', async () => {
    const read = readFixture('broken');

    await expect(read).rejects.toBeInstanceOf(SurfaceExtractionException);
    await expect(read).rejects.toThrow(/demo\/oops\.py/);
    await expect(read).rejects.toMatchObject({
      diagnosticCode: 'Breaking/SurfaceUnreadable',
      reportedPaths: [join(fixtures, 'broken', 'demo', 'oops.py'), join(fixtures, 'broken')],
    });
  });

  it('rejects a directory that holds no Python package, naming it', async () => {
    await expect(readFixture('empty')).rejects.toThrow(/no Python package/);
    await expect(readFixture('empty')).rejects.toMatchObject({
      reportedPaths: [join(fixtures, 'empty')],
    });
  });

  it.each([
    ['missing-import', /demo\/__init__\.py:1: imports demo\.gone/],
    ['climbing-import', /demo\/__init__\.py:1: a relative import climbs above the package root/],
    ['stale-all', /demo\/__init__\.py: the public name ghost resolves to nothing/],
  ])('gives Breaking/SurfaceUnreadable for %s, naming the file', async (fixture, message) => {
    const read = readFixture(fixture);

    await expect(read).rejects.toBeInstanceOf(SurfaceExtractionException);
    await expect(read).rejects.toThrow(message);
    await expect(read).rejects.toMatchObject({ diagnosticCode: 'Breaking/SurfaceUnreadable' });
  });

  it('shows a parameter made keyword-only, or positional-only, in the signature text', async () => {
    const textOf = async (fixture: string): Promise<string | undefined> =>
      (await readFixture(fixture)).symbols.find((symbol) => symbol.path === 'f')?.typeText;
    const plain = await textOf('signature-plain');
    const keywordOnly = await textOf('signature-keyword-only');
    const positionalOnly = await textOf('signature-positional-only');

    expect(plain).toBe('(a: int, b: int) -> None');
    expect(keywordOnly).toBe('(a: int, *, b: int) -> None');
    expect(positionalOnly).toBe('(a: int, b: int, /) -> None');
  });

  it('drops the implementation of an overloaded module function from its type text', async () => {
    const surface = await readFixture('signature-overloads');
    const overloaded = surface.symbols.find((symbol) => symbol.path === 'f');

    expect(overloaded?.typeText).toBe('((a: int, /) -> int) & ((a: str) -> str)');
    expect(overloaded?.returnTypeText).toBeNull();
  });

  it('gives an overloaded parameter the keyword passing when any overload accepts its name', async () => {
    const surface = await readFixture('signature-overloads');
    const parameters = surface.symbols.find((symbol) => symbol.path === 'f')?.parameters;

    expect(parameters).toEqual([
      { name: 'a', passing: ParameterPassing.keyword, typeText: 'int', isOptional: false },
    ]);
  });

  it('fills the classifier fields: parameter and return types, owner, never type-only or protected', async () => {
    const surface = await readFixture('shapes');
    const find = (path: string): ISurfaceSymbol | undefined =>
      surface.symbols.find((symbol) => symbol.path === path);

    expect(find('helper')).toMatchObject({
      returnTypeText: 'str',
      owner: null,
      parameters: [{ typeText: 'int' }, { typeText: 'float' }, { typeText: 'str' }],
    });
    expect(find('DemoClient.items.create')?.returnTypeText).toBeNull();
    expect(find('DemoClient.items.create')?.owner).toBeNull();
    expect(find('Message#id')).toMatchObject({
      returnTypeText: null,
      owner: { declaration: 'demo.models:Message', path: 'Message' },
    });
    expect(surface.symbols.some((symbol) => symbol.isTypeOnly || symbol.isProtected)).toBe(false);
  });

  it('reports a Python owner move as one ownerMoved, not every member removed and added', async () => {
    const changes = new SurfaceDiffService().diff(
      await readFixture('owner-base'),
      await readFixture('owner-head'),
    );

    expect(changes.filter((change) => change.kind === SurfaceChangeKind.ownerMoved)).toEqual([
      expect.objectContaining({ path: 'Message', renamedFrom: 'models.Message' }),
    ]);
    expect(changes.some((change) => change.kind === SurfaceChangeKind.removed)).toBe(false);
    expect(changes.some((change) => change.path.includes('#'))).toBe(false);
  });
});
