import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { buildModel, typeScriptWriter } from '../test-support/sdk-pipeline.spec-support.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const fixtureDirectory = join(repositoryRoot, 'test/fixtures/sdk-model/property-order');
/** hypeman-ts `22f83f9d`'s `instances.ts`, cached by `pnpm reference:fetch` (never committed). */
const pinnedInstances = join(
  repositoryRoot,
  'test/reference/.cache/hypeman-ts-22f83f9d-source/src/resources/instances/instances.ts',
);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-property-order-'));

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Writes the property-order fixture's TypeScript SDK.
 *
 * @param configFile - `stainless.yml` (sorted) or `unsorted.stainless.yml` (`false`).
 * @returns the written files.
 */
async function writePropertyOrder(configFile: string): Promise<readonly IOutputFile[]> {
  const model = await buildModel(
    temporaryDirectory,
    readFileSync(join(fixtureDirectory, 'openapi.yml'), 'utf8'),
    readFileSync(join(fixtureDirectory, configFile), 'utf8'),
  );
  return typeScriptWriter.write(model, {
    generatorVersion: '0.0.0-test',
    sdkJson: null,
    dependencyReleases: new Map(),
  });
}

/**
 * Lists the member names of an interface, top-level or in a namespace, in written order.
 *
 * @param text - the source.
 * @param name - the interface's name.
 * @returns the member names.
 */
function listMembers(text: string, name: string): string[] {
  const lines = text.split('\n');
  const start = lines.findIndex((line) =>
    line.trimStart().startsWith(`export interface ${name} {`),
  );
  if (start < 0) {
    throw new Error(`${name} is declared`);
  }
  const indent = /^ */.exec(lines[start] ?? '')?.[0] ?? '';
  const end = lines.indexOf(`${indent}}`, start);
  const memberIndent = `${indent}  `;
  return lines
    .slice(start + 1, end)
    .filter((line) => line.startsWith(memberIndent))
    .flatMap((line) => /^'?([\w-]+)'?\??:/.exec(line.slice(memberIndent.length))?.[1] ?? []);
}

/** The members of an interface the written SDK declares. */
function listWrittenMembers(files: readonly IOutputFile[], name: string): string[] {
  const file = files.find(({ content }) => content.includes(`interface ${name} {`));
  if (file === undefined) {
    throw new Error(`the SDK declares ${name}`);
  }
  return listMembers(file.content, name);
}

describe('TypeScript writes fields in the SDK model order (F20, M18 task 1368)', () => {
  it('sorts models, inline objects and params as Stainless does by default, a header block after the body one (grid-js-sdk transfer-in.ts:76-98@417cbde7)', async () => {
    const files = await writePropertyOrder('stainless.yml');

    expect(listWrittenMembers(files, 'VolumeMount')).toEqual([
      'mount_path',
      'volume_id',
      'overlay',
      'overlay_size',
      'readonly',
    ]);
    expect(listWrittenMembers(files, 'Instance')).toEqual([
      'id',
      'created_at',
      'name',
      'gpu',
      'tags',
      'volumes',
    ]);
    expect(listWrittenMembers(files, 'GPU')).toEqual(['mdev_uuid', 'profile']);
    expect(listWrittenMembers(files, 'InstanceCreateParams')).toEqual([
      'image',
      'name',
      'cmd',
      'vcpus',
      'Idempotency-Key',
    ]);
  });

  it('keeps spec order under settings.sort_schema_properties: false, as isaacus-typescript does (rerankings.ts:77-132@3c85fd30)', async () => {
    const files = await writePropertyOrder('unsorted.stainless.yml');

    expect(listWrittenMembers(files, 'VolumeMount')).toEqual([
      'volume_id',
      'mount_path',
      'readonly',
      'overlay',
      'overlay_size',
    ]);
    expect(listWrittenMembers(files, 'InstanceCreateParams')).toEqual([
      'Idempotency-Key',
      'name',
      'image',
      'vcpus',
      'cmd',
    ]);
  });

  it.skipIf(!existsSync(pinnedInstances))(
    'hypeman-ts-22f83f9d: VolumeMount has the member order of the pin (src/resources/instances/instances.ts:743-769@22f83f9d)',
    async () => {
      const files = await writePropertyOrder('stainless.yml');

      expect(listWrittenMembers(files, 'VolumeMount')).toEqual(
        listMembers(readFileSync(pinnedInstances, 'utf8'), 'VolumeMount'),
      );
    },
  );
});
