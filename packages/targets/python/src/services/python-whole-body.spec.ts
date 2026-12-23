import type { ISdkModel } from '@stainlex/sdk-model';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildConformanceFixtureModel } from '../../test/fixture-model.js';
import type { IPythonResourceLocation } from '../interfaces/i-python-resource-location.js';
import { honchoSurface } from '../test-support/python-surface-fixtures.spec-support.js';
import { buildSurfaceModel, readPinnedFile } from '../test-support/python-surface.spec-support.js';
import {
  createTestResourceFileService,
  createTestTypesServices,
  formatPythonSource,
  formatTypeModule,
  withPythonPackage,
} from './python-fixture.spec-support.js';

const resourceFileService = createTestResourceFileService();
const { modelFileService, paramsFileService, pythonLayoutService } = createTestTypesServices();

/**
 * Finds a written resource by its client path, its methods reduced to one.
 *
 * @param model - the SDK model.
 * @param names - the resource's names from the client.
 * @param methodName - the one method kept.
 * @returns where the resource is written.
 */
function requireResource(
  model: ISdkModel,
  names: readonly string[],
  methodName: string,
): IPythonResourceLocation {
  const location = pythonLayoutService
    .listWrittenResources(model)
    .find((candidate) => candidate.names.join('.') === names.join('.'));
  if (location === undefined) {
    throw new Error(`no resource ${names.join('.')}`);
  }
  const methods = location.resource.methods.filter(({ name }) => name === methodName);
  return { ...location, resource: { ...location.resource, methods } };
}

/**
 * Writes a reduced resource's module as Python, formatted.
 *
 * @param model - the SDK model.
 * @param location - the resource, reduced to one method.
 * @returns the module's lines.
 */
async function writeResourceLines(
  model: ISdkModel,
  location: IPythonResourceLocation,
): Promise<string[]> {
  const file = resourceFileService.buildResourceFile(
    model,
    location,
    modelFileService.mapModelsByName(model),
  );
  return (await formatPythonSource(file)).split('\n');
}

/**
 * Writes a reduced resource's one params module as Python, formatted.
 *
 * @param model - the SDK model.
 * @param location - the resource, reduced to one method.
 * @returns the module's lines.
 */
async function writeParamsLines(
  model: ISdkModel,
  location: IPythonResourceLocation,
): Promise<string[]> {
  const [method] = location.resource.methods;
  if (method === undefined) {
    throw new Error('the resource keeps no method');
  }
  const module = paramsFileService.buildParamsModule(
    method,
    location.typesDirectory,
    modelFileService.mapModelsByName(model),
    model.casing,
  );
  return (await formatTypeModule(module)).split('\n');
}

/**
 * Reads lines of a pinned file.
 *
 * @param path - the file below `src/honcho_core/`.
 * @param first - the first line, 1-based.
 * @param last - the last line, 1-based, included.
 * @returns the lines.
 */
function readPinnedLines(path: string, first: number, last: number): string[] {
  return readPinnedFile(honchoSurface, path)
    .split('\n')
    .slice(first - 1, last);
}

/**
 * The lines of a written module from the first line that starts with `start`, as many as given.
 *
 * @param lines - the module's lines.
 * @param start - what the first line starts with.
 * @param count - how many lines.
 * @returns the lines.
 */
function sliceFrom(lines: readonly string[], start: string, count: number): string[] {
  const index = lines.findIndex((line) => line.startsWith(start));
  return lines.slice(index, index + count);
}

const peersPath = 'resources/workspaces/sessions/peers.py';
const peersNames = ['workspaces', 'sessions', 'peers'];

describe('a body sent whole (task 1324)', () => {
  let honcho: ISdkModel;

  beforeAll(async () => {
    honcho = await buildSurfaceModel(honchoSurface, false);
  });

  it('honcho-python-core-9be4f056: writes a map body as the keyword argument body after workspace_id, guarded paths, sent as itself through the params type (H resources/workspaces/sessions/peers.py:112-117,144-149@9be4f05)', async () => {
    const written = await writeResourceLines(honcho, requireResource(honcho, peersNames, 'add'));

    expect(sliceFrom(written, '    def add(', 6)).toEqual(readPinnedLines(peersPath, 112, 117));
    expect(written).toEqual(expect.arrayContaining(readPinnedLines(peersPath, 144, 147)));
    expect(written).toContain(readPinnedLines(peersPath, 149, 149)[0]);
  });

  it('honcho-python-core-9be4f056: writes an array body as SequenceNotStr[str], transformed by its own annotation (H resources/workspaces/sessions/peers.py:201-206,238@9be4f05)', async () => {
    const written = await writeResourceLines(honcho, requireResource(honcho, peersNames, 'remove'));

    expect(sliceFrom(written, '    def remove(', 6)).toEqual(readPinnedLines(peersPath, 201, 206));
    expect(written).toContain(readPinnedLines(peersPath, 238, 238)[0]);
    expect(written.join('\n')).not.toContain('peer_remove_params');
  });

  it.each([
    ['add', 'peer_add_params.py', 'class PeerAddParams', 13],
    ['set', 'peer_set_params.py', 'class PeerSetParams', 13],
    ['remove', 'peer_remove_params.py', 'class PeerRemoveParams', 12],
  ])(
    'honcho-python-core-9be4f056: writes the %s params type with body: Required[...] documented by the body schema, as H does (H types/workspaces/sessions/%s@9be4f05)',
    async (methodName, fileName, classLine, firstLine) => {
      const written = await writeParamsLines(
        honcho,
        requireResource(honcho, peersNames, methodName),
      );

      expect(sliceFrom(written, classLine, 5)).toEqual(
        readPinnedLines(`types/workspaces/sessions/${fileName}`, firstLine, firstLine + 4),
      );
    },
  );

  it.each([[['workspaces', 'peers', 'sessions']], [['workspaces', 'sessions', 'messages']]])(
    'honcho-python-core-9be4f056: still refuses the nullable model body of %j list, which H spreads into its fields (H resources/workspaces/workspaces.py:135-167@9be4f05)',
    async (names) => {
      const location = requireResource(honcho, names, 'list');

      await expect(writeParamsLines(honcho, location)).rejects.toThrow(UnwritableSdkModelException);
    },
  );

  it('serialisation-whole-body tags.replace: sends the array body as itself beside two path parameters', async () => {
    const model = withPythonPackage(
      await buildConformanceFixtureModel('serialisation-whole-body'),
      'conformance',
    );
    const written = (
      await writeResourceLines(model, requireResource(model, ['tags'], 'replace'))
    ).map((line) => line.trim());

    expect(written).toEqual(
      expect.arrayContaining([
        'item_id: str,',
        'group_id: str,',
        'body: SequenceNotStr[str],',
        'body=maybe_transform(body, SequenceNotStr[str]),',
        'body=await async_maybe_transform(body, SequenceNotStr[str]),',
      ]),
    );
  });
});
