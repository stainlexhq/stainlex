import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { IUnwritableShape } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { resolveFixtureConfigPath } from '../../../../../test/support/fixture-config-path.mjs';
import { buildConformanceFixtureModel, buildFixtureModel } from '../../test/fixture-model.js';
import {
  createTestPythonModule,
  withPythonPackage,
} from '../services/python-fixture.spec-support.js';
import { pythonRefusalRegistry } from './python-refusal-registry.constant.js';
import { pythonTarget } from './python-target.constant.js';

/** The conformance fixtures, one SDK each. */
const conformanceFixturesDirectory = fileURLToPath(
  new URL('../../../../conformance/fixtures/', import.meta.url),
);

/** The writer's own fixtures (`test/fixtures/target-python`). */
const targetFixturesDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/target-python/', import.meta.url),
);

/** Text that is the maintainer's, never the user's: an owner, a phase, a milestone or a pin. */
const internalReference = /\bF\d+\b|\bphase \d|\(M\d|@[0-9a-f]{7}|UNCONFIRMED|ON-\d+/;

/** Every shape the writer refuses of the conformance fixtures and its own fixtures with a config. */
async function listFixtureShapes(): Promise<IUnwritableShape[]> {
  const { pythonWriter } = createTestPythonModule();
  const conformanceModels = await Promise.all(
    readdirSync(conformanceFixturesDirectory).map((name) => buildConformanceFixtureModel(name)),
  );
  const targetModels = await Promise.all(
    readdirSync(targetFixturesDirectory)
      .map((name) => join(targetFixturesDirectory, name))
      .filter((directory) => existsSync(resolveFixtureConfigPath(directory)))
      .map((directory) => buildFixtureModel(directory, [pythonTarget])),
  );
  return [...conformanceModels, ...targetModels].flatMap(
    (model) => pythonWriter.inspect(withPythonPackage(model, 'acme')).shapes,
  );
}

describe('the Python refusal registry (task 1312)', () => {
  let shapes: IUnwritableShape[] = [];

  beforeAll(async () => {
    shapes = await listFixtureShapes();
  });

  it('builds every refusal from a registry row', () => {
    const unmatched = shapes.filter(
      (shape) =>
        !pythonRefusalRegistry.some(
          ({ row }) =>
            row.kind === shape.kind &&
            row.owner === shape.owner &&
            (shape.userPhrase === row.userPhrase ||
              shape.userPhrase?.startsWith(`${row.userPhrase} (`) === true),
        ),
    );

    expect(shapes.length).toBeGreaterThan(20);
    expect(unmatched).toEqual([]);
  });

  it('keeps owners, phases and evidence refs out of every user phrase', () => {
    expect(
      pythonRefusalRegistry.filter(({ row }) => internalReference.test(row.userPhrase)),
    ).toEqual([]);
  });

  it('gives every row a stable id of its own, for the support matrix', () => {
    const ids = pythonRefusalRegistry.map(({ id }) => id);

    expect(new Set(ids).size).toBe(ids.length);
  });

  it('names the member of a method, a resource or a model refusal', () => {
    const memberShapes = shapes.filter(({ description }) =>
      /^(method|resource|model) /.test(description),
    );

    expect(memberShapes.length).toBeGreaterThan(0);
    expect(memberShapes.filter(({ subject }) => subject === undefined)).toEqual([]);
  });
});
