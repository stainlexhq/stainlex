import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ISdkModel } from '@stainlex/sdk-model';

import type { IReferenceFixture } from '../../../../../test/reference/interfaces/i-reference-fixture.js';
import { buildFixtureModel } from '../../test/fixture-model.js';
import type { ISurfaceBuild } from '../interfaces/i-surface-build.js';
import type { ISurfaceFixture } from '../interfaces/i-surface-fixture.js';
import { createTestPythonModule } from '../services/python-fixture.spec-support.js';

/** The repository root, which the fixtures' paths are relative to. */
export const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

/** Where `pnpm reference:fetch` caches the pinned specs and SDK sources (never committed). */
const referenceCache = join(repositoryRoot, 'test', 'reference', '.cache');

/** The generator version stamped into the written files' headers. */
const generatorVersion = '0.0.0-spec';

/**
 * Reads a fixture's `reference.json`: the pinned spec and the pinned SDK commit.
 *
 * @param fixture - the checklist SDK.
 * @returns the reference fixture.
 */
export function readReference(fixture: ISurfaceFixture): IReferenceFixture {
  const path = join(
    repositoryRoot,
    'test',
    'reference',
    fixture.referenceDirectory,
    'reference.json',
  );
  return JSON.parse(readFileSync(path, 'utf8')) as IReferenceFixture;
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
 * Resolves the pinned SDK's package directory, `src/<pkg>/` of the cached source tree.
 *
 * @param fixture - the checklist SDK.
 * @returns the absolute directory.
 */
function requirePinnedPackage(fixture: ISurfaceFixture): string {
  return requireCached(
    join(readReference(fixture).tests.cacheDirectory, 'src', fixture.packageName),
  );
}

/**
 * Reads one file of the pinned SDK, below `src/<pkg>/`.
 *
 * @param fixture - the checklist SDK.
 * @param path - the file's path below `src/<pkg>/`.
 * @returns its text.
 */
export function readPinnedFile(fixture: ISurfaceFixture, path: string): string {
  return readFileSync(join(requirePinnedPackage(fixture), path), 'utf8');
}

/**
 * Lists every file of the pinned SDK below `src/<pkg>/`, as POSIX paths, sorted.
 *
 * @param fixture - the checklist SDK.
 * @returns the paths.
 */
export function listPinnedFiles(fixture: ISurfaceFixture): string[] {
  const directory = requirePinnedPackage(fixture);
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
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
function readPinnedSpec(fixture: ISurfaceFixture): string {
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
 * Removes top-level resources from a block-style config: each `  <name>:` block under
 * `resources:`, up to the next line at the same or a shallower indentation.
 *
 * @param config - the config's text.
 * @param names - the resources to remove.
 * @returns the reduced text.
 */
export function dropResources(config: string, names: readonly string[]): string {
  const headers = new Set(names.map((name) => `  ${name}:`));
  let isInResources = false;
  let isDropping = false;
  return config
    .split('\n')
    .filter((line) => {
      const indent = line.length - line.trimStart().length;
      if (line.trim() !== '' && indent <= 2) {
        isInResources = line === 'resources:' || (isInResources && indent === 2);
        isDropping = isInResources && headers.has(line.trimEnd());
      }
      return !isDropping;
    })
    .join('\n');
}

/**
 * Adds a fixture's config insertions, each after its anchor line.
 *
 * @param config - the committed config's text.
 * @param fixture - the checklist SDK.
 * @returns the config with the lines added.
 * @throws Error when an anchor does not occur exactly once.
 */
function insertConfigLines(config: string, fixture: ISurfaceFixture): string {
  return fixture.configInsertions.reduce((text, { anchor, lines }) => {
    const configLines = text.split('\n');
    const index = configLines.indexOf(anchor);
    if (index === -1 || configLines.lastIndexOf(anchor) !== index) {
      throw new Error(`${fixture.configPath} does not have the line "${anchor}" exactly once`);
    }
    return [...configLines.slice(0, index + 1), ...lines, ...configLines.slice(index + 1)].join(
      '\n',
    );
  }, config);
}

/**
 * Writes the config a fixture builds: the committed one, with its config insertions, the Python
 * target added when the fixture names an overlay, and the recorded reduction applied when asked.
 */
function buildConfigText(fixture: ISurfaceFixture, isReduced: boolean): string {
  const committed = insertConfigLines(
    readFileSync(join(repositoryRoot, fixture.configPath), 'utf8'),
    fixture,
  );
  const overlaid =
    fixture.pythonTargetOverlay === null
      ? committed
      : committed.replace(/^targets:\n/m, `targets:\n  python: ${fixture.pythonTargetOverlay}\n`);
  return isReduced ? dropResources(overlaid, fixture.droppedResources ?? []) : overlaid;
}

/**
 * Builds a checklist SDK's model through the real pipeline, from its config and pinned spec.
 * Nothing touches the network.
 *
 * @param fixture - the checklist SDK.
 * @param isReduced - whether to drop the fixture's recorded resources first.
 * @returns the SDK model.
 */
export async function buildSurfaceModel(
  fixture: ISurfaceFixture,
  isReduced: boolean,
): Promise<ISdkModel> {
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-python-surface-'));
  try {
    writeFileSync(join(directory, 'stainless.yml'), buildConfigText(fixture, isReduced));
    writeFileSync(join(directory, 'openapi.yml'), readPinnedSpec(fixture));
    return await buildFixtureModel(directory, ['python']);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/**
 * Builds a checklist SDK through the real pipeline and the Python writer: it inspects the model,
 * and writes it when nothing is refused. Nothing touches the network.
 *
 * @param fixture - the checklist SDK.
 * @param isReduced - whether to drop the fixture's recorded resources first.
 * @returns the refusals and, when written, the files.
 */
export async function buildSurface(
  fixture: ISurfaceFixture,
  isReduced: boolean,
): Promise<ISurfaceBuild> {
  const model = await buildSurfaceModel(fixture, isReduced);
  const { pythonWriter } = createTestPythonModule();
  const refusals = pythonWriter.inspect(model).shapes.map(({ description }) => description);
  if (refusals.length > 0) {
    return { refusals, files: null };
  }
  const files = await pythonWriter.write(model, {
    generatorVersion,
    sdkJson: null,
    dependencyReleases: new Map(),
  });
  return { refusals, files: new Map(files.map(({ path, content }) => [path, content])) };
}
