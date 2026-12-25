import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createGoModule } from '../go.module.js';
import { hypemanSurface } from '../test-support/go-surface-fixtures.spec-support.js';
import { buildGoSurface, repositoryRoot } from '../test-support/go-surface.spec-support.js';

const fixtureDirectory = join(repositoryRoot, 'test/fixtures/sdk-model/property-order');
/** hypeman-go `0.21.0`, cached by `pnpm reference:fetch` (never committed). */
const pinnedHypemanInstance = join(
  repositoryRoot,
  'test/reference/.cache/hypeman-go-0.21.0-source/instance.go',
);
const { yamlSourceService } = createSourcePositionsModule();
const { modelNamingService } = createSdkModelModule(
  createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
  createConfigModule(yamlSourceService),
);
const { goWriter } = createGoModule(modelNamingService);

/**
 * Writes the property-order fixture's Go SDK and joins its `.go` files.
 *
 * @param configFile - `stainless.yml` (sorted) or `unsorted.stainless.yml` (`false`).
 * @returns the Go sources, joined.
 */
async function writePropertyOrder(configFile: string): Promise<string> {
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-go-property-order-'));
  try {
    // The fixture's header parameter is left out: Go writes headers in their own last run.
    writeFileSync(
      join(directory, 'openapi.yml'),
      readFileSync(join(fixtureDirectory, 'openapi.yml'), 'utf8').replace(
        /^ {6}parameters:\n.*Idempotency-Key.*\n/m,
        '',
      ),
    );
    copyFileSync(join(fixtureDirectory, configFile), join(directory, 'stainless.yml'));
    const model = await buildFixtureModel(directory, ['go']);
    const files = await goWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    return files
      .filter(({ path }) => path.endsWith('.go'))
      .map(({ content }) => content)
      .join('\n');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/**
 * Lists the JSON names of a struct's fields, in declared order, its `JSON` metadata struct aside.
 *
 * @param source - Go source holding the struct.
 * @param name - the struct's name.
 * @returns the wire names.
 */
function listStructWireNames(source: string, name: string): string[] {
  const start = source.indexOf(`\ntype ${name} struct {`);
  if (start < 0) {
    throw new Error(`${name} is declared`);
  }
  const body = source.slice(start, source.indexOf('\n}\n', start));
  return [...body.matchAll(/^\t\w+ +[^\n]*`json:"([^",]+)/gm)].map(
    ([, wireName]) => wireName ?? '',
  );
}

describe('Go writes fields in the SDK model order (F23, M18 task 1368)', () => {
  it('sorts structs and params as Stainless does by default (hypeman-go instance.go:1299-1310, onebusaway-go agency.go:94-104)', async () => {
    const source = await writePropertyOrder('stainless.yml');

    expect(listStructWireNames(source, 'VolumeMount')).toEqual([
      'mount_path',
      'volume_id',
      'overlay',
      'overlay_size',
      'readonly',
    ]);
    expect(listStructWireNames(source, 'Instance')).toEqual([
      'id',
      'created_at',
      'name',
      'gpu',
      'tags',
      'volumes',
    ]);
    // `param.Opt` fields lead the optional ones (`orderParamsFields`), each run in this order.
    expect(listStructWireNames(source, 'InstanceNewParams')).toEqual([
      'image',
      'name',
      'vcpus',
      'cmd',
    ]);
  });

  it('keeps spec order under settings.sort_schema_properties: false', async () => {
    const source = await writePropertyOrder('unsorted.stainless.yml');

    expect(listStructWireNames(source, 'VolumeMount')).toEqual([
      'volume_id',
      'mount_path',
      'readonly',
      'overlay',
      'overlay_size',
    ]);
    expect(listStructWireNames(source, 'Instance')).toEqual([
      'name',
      'tags',
      'id',
      'created_at',
      'gpu',
      'volumes',
    ]);
  });

  it.skipIf(!existsSync(pinnedHypemanInstance))(
    'hypeman-go-0.21.0: VolumeMount and VolumeMountParam have the field order of the pin (instance.go:1299-1350)',
    async () => {
      const { files } = await buildGoSurface(hypemanSurface);
      const written = files?.get('instance.go') ?? '';
      const pinned = readFileSync(pinnedHypemanInstance, 'utf8');

      expect(listStructWireNames(written, 'VolumeMount')).toEqual(
        listStructWireNames(pinned, 'VolumeMount'),
      );
      expect(listStructWireNames(written, 'VolumeMountParam')).toEqual(
        listStructWireNames(pinned, 'VolumeMountParam'),
      );
    },
  );
});
