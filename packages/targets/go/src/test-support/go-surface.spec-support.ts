import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';

import type { IReferenceFixture } from '../../../../../test/reference/interfaces/i-reference-fixture.js';
import { buildFixtureModel } from '../../test/fixture-model.js';
import { createGoModule } from '../go.module.js';
import type { IGoSurfaceBuild } from '../interfaces/i-go-surface-build.js';
import type { IGoPinnedReference } from '../interfaces/i-go-pinned-reference.js';
import type { IGoSurfaceFixture } from '../interfaces/i-go-surface-fixture.js';
import type { IGoSyntheticPagedFixture } from '../interfaces/i-go-synthetic-paged-fixture.js';
import type { GoWriter } from '../services/go.writer.js';

/** The repository root, which the fixtures' paths are relative to. */
export const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

/** Where `pnpm reference:fetch` caches the pinned specs and SDK sources (never committed). */
const referenceCache = join(repositoryRoot, 'test', 'reference', '.cache');

/** The generator version stamped into the written files' headers. */
const generatorVersion = '0.0.0-spec';

/** Each pin's parsed `reference.json`, by its directory: read once per run. */
const references = new Map<string, IReferenceFixture>();

/**
 * Says whether a value is an object whose named key is a string.
 *
 * @param value - the value.
 * @param key - the key.
 * @returns `true` when the key holds a string.
 */
function hasString(value: unknown, key: string): boolean {
  return typeof value === 'object' && value !== null && typeof Reflect.get(value, key) === 'string';
}

/**
 * Says whether a parsed `reference.json` has the fields this checklist reads: the pinned commit
 * and cache directory, and the spec's cache file and SHA-256 as strings when present.
 *
 * @param value - the parsed JSON.
 * @returns `true` when it is a reference fixture.
 */
function isReferenceFixture(value: unknown): value is IReferenceFixture {
  if (typeof value !== 'object' || value === null || !('tests' in value)) {
    return false;
  }
  const isOptionalString = (key: string): boolean => !(key in value) || hasString(value, key);
  return (
    hasString(value.tests, 'commit') &&
    hasString(value.tests, 'cacheDirectory') &&
    isOptionalString('specCacheFile') &&
    isOptionalString('specSha256')
  );
}

/**
 * Reads a pin's `reference.json` once: the pinned spec, when there is one, and the pinned SDK commit.
 *
 * @param pinned - the pinned SDK.
 * @returns the reference fixture.
 * @throws Error when the file lacks the fields the checklist reads.
 */
export function readReference({ referenceDirectory }: IGoPinnedReference): IReferenceFixture {
  const cached = references.get(referenceDirectory);
  if (cached !== undefined) {
    return cached;
  }
  const path = join(repositoryRoot, 'test', 'reference', referenceDirectory, 'reference.json');
  const reference: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isReferenceFixture(reference)) {
    throw new Error(`${path} is not a reference fixture`);
  }
  references.set(referenceDirectory, reference);
  return reference;
}

/**
 * Resolves a path below the reference cache.
 *
 * @param path - the path below `test/reference/.cache/`.
 * @returns the absolute path.
 * @throws Error naming `pnpm reference:fetch` when it is not cached: a pinned fixture is never skipped.
 */
function requireCached(path: string): string {
  const file = join(referenceCache, path);
  if (!existsSync(file)) {
    throw new Error(
      `${path} is not cached at ${file}. Run pnpm reference:fetch once (it needs the network); this spec never fetches.`,
    );
  }
  return file;
}

/**
 * Resolves the pinned SDK's module root in the cache.
 *
 * @param fixture - the checklist SDK.
 * @returns the absolute directory.
 */
function requirePinnedModule(fixture: IGoPinnedReference): string {
  return requireCached(readReference(fixture).tests.cacheDirectory);
}

/**
 * Reads one file of the pinned SDK.
 *
 * @param fixture - the checklist SDK.
 * @param path - the file's path from the module root.
 * @returns its text.
 */
export function readPinnedFile(fixture: IGoPinnedReference, path: string): string {
  return readFileSync(join(requirePinnedModule(fixture), path), 'utf8');
}

/**
 * Lists every `.go` file of the pinned SDK, as POSIX paths from the module root, sorted.
 *
 * @param fixture - the checklist SDK.
 * @returns the paths.
 */
export function listPinnedGoFiles(fixture: IGoPinnedReference): string[] {
  const directory = requirePinnedModule(fixture);
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.go'))
    .map((entry) => relative(directory, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort();
}

/**
 * Reads the pinned spec from the cache, checking its SHA-256 against the pin.
 *
 * @param fixture - the checklist SDK.
 * @returns the spec's text.
 * @throws Error when the fixture pins no spec or the cached spec does not match its pin.
 */
function readPinnedSpec(fixture: IGoSurfaceFixture): string {
  const { specCacheFile, specSha256 } = readReference(fixture);
  if (specCacheFile === undefined || specSha256 === undefined) {
    throw new Error(`${fixture.referenceDirectory} pins no spec`);
  }
  const spec = readFileSync(requireCached(specCacheFile), 'utf8');
  const sha256 = createHash('sha256').update(spec).digest('hex');
  if (sha256 !== specSha256) {
    throw new Error(`${specCacheFile} has SHA-256 ${sha256}, not the pinned ${specSha256}`);
  }
  return spec;
}

/**
 * Writes the config a fixture builds: the committed one, with its `go` target block added under
 * `targets:` when the fixture names one.
 *
 * @param fixture - a checklist SDK with a config.
 * @param configPath - the fixture's committed config, relative to the repository root.
 * @returns the config's text.
 */
function buildConfigText(fixture: IGoSurfaceFixture, configPath: string): string {
  const committed = readFileSync(join(repositoryRoot, configPath), 'utf8').replace(/\r\n/g, '\n');
  return fixture.goTargetOverlay === null
    ? committed
    : committed.replace(/^targets:\n/m, `targets:\n${fixture.goTargetOverlay}\n`);
}

/**
 * Builds the Go writer on the SDK model's own namer, as the composition root does.
 *
 * @returns the Go writer.
 */
function createGoWriter(): GoWriter {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  return createGoModule(modelNamingService).goWriter;
}

/**
 * Builds an SDK from a config and a spec through the real pipeline and the Go writer: it inspects
 * the model, and writes it when nothing is refused. Nothing touches the network.
 *
 * @param config - the Stainless config's text.
 * @param spec - the OpenAPI spec's text.
 * @returns the refusals and, when written, the files.
 */
async function buildFromTexts(config: string, spec: string): Promise<IGoSurfaceBuild> {
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-go-surface-'));
  try {
    writeFileSync(join(directory, 'stainless.yml'), config);
    writeFileSync(join(directory, 'openapi.yml'), spec);
    const model = await buildFixtureModel(directory, ['go']);
    const goWriter = createGoWriter();
    const refusals = goWriter.inspect(model).shapes.map(({ description }) => description);
    if (refusals.length > 0) {
      return { refusals, files: null };
    }
    const files = await goWriter.write(model, {
      generatorVersion,
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    return { refusals, files: new Map(files.map(({ path, content }) => [path, content])) };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/**
 * Builds a checklist SDK from its committed config and its pinned spec, whose SHA-256 is checked.
 *
 * @param fixture - a checklist SDK with a config and a pinned spec.
 * @returns the refusals and, when written, the files.
 * @throws Error when the fixture has no config to build.
 */
export function buildGoSurface(fixture: IGoSurfaceFixture): Promise<IGoSurfaceBuild> {
  if (fixture.configPath === null) {
    throw new Error(`${fixture.name} has no config to build`);
  }
  return buildFromTexts(buildConfigText(fixture, fixture.configPath), readPinnedSpec(fixture));
}

/**
 * Builds a synthetic paged SDK in a pinned SDK's shape.
 *
 * @param fixture - the synthetic paged API.
 * @returns the refusals and, when written, the files.
 */
export function buildSyntheticSurface(fixture: IGoSyntheticPagedFixture): Promise<IGoSurfaceBuild> {
  return buildFromTexts(fixture.config, fixture.spec);
}
