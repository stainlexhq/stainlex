import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IUnwritableShape } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createGoModule } from '../go.module.js';
import { goRefusalRegistry } from './go-refusal-registry.constant.js';
import { goTarget } from './go-target.constant.js';

/** The conformance fixtures, one SDK each. */
const conformanceFixturesDirectory = fileURLToPath(
  new URL('../../../../conformance/fixtures/', import.meta.url),
);

/** Text that is the maintainer's, never the user's: an owner, a phase, a milestone or a pin. */
const internalReference = /\bF\d+\b|\bphase \d|\(M\d|@[0-9a-f]{7}|UNCONFIRMED|ON-\d+/;

/**
 * A model on the v2 surface: its Go target with `enable_v2: true`, or itself when it has none.
 *
 * @param model - the fixture's model, on the surface its config selects.
 * @returns the model on v2.
 */
function toV2Model(model: ISdkModel): ISdkModel {
  return model.goTarget === null
    ? model
    : { ...model, goTarget: { ...model.goTarget, enableV2: true } };
}

/** Every shape the writer refuses of the conformance fixtures, on both surfaces. */
async function listFixtureShapes(): Promise<IUnwritableShape[]> {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  const models = await Promise.all(
    readdirSync(conformanceFixturesDirectory).map((name) =>
      buildFixtureModel(join(conformanceFixturesDirectory, name), [goTarget]),
    ),
  );
  return models.flatMap((model) => [
    ...goWriter.inspect(model).shapes,
    ...goWriter.inspect(toV2Model(model)).shapes,
  ]);
}

describe('the Go refusal registry (task 1312)', () => {
  let shapes: IUnwritableShape[] = [];

  beforeAll(async () => {
    shapes = await listFixtureShapes();
  });

  it('builds every refusal from a registry row', () => {
    const unmatched = shapes.filter(
      (shape) =>
        !goRefusalRegistry.some(
          ({ row }) =>
            row.kind === shape.kind &&
            row.owner === shape.owner &&
            (shape.userPhrase === row.userPhrase ||
              shape.userPhrase?.startsWith(`${row.userPhrase} (`) === true),
        ),
    );

    expect(shapes.length).toBeGreaterThan(10);
    expect(unmatched).toEqual([]);
  });

  it('keeps owners, phases and evidence refs out of every user phrase', () => {
    expect(goRefusalRegistry.filter(({ row }) => internalReference.test(row.userPhrase))).toEqual(
      [],
    );
  });

  it('gives every row a stable id of its own, for the support matrix', () => {
    const ids = goRefusalRegistry.map(({ id }) => id);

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
