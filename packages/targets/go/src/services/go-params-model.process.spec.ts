import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { GoSurface } from '../enums/go-surface.enum.js';
import { createGoModule } from '../go.module.js';
import {
  buildShapeModel,
  checkShapeSdk,
  createShapeWriter,
  toShapeGoTarget,
  writeShapeSdk,
} from '../test-support/go-shape-sdk.spec-support.js';

/** Reads a file of the fixture whose models have a `param_model`. */
const readFixture = (name: string): string =>
  readFileSync(
    fileURLToPath(
      new URL(`../../../../../test/fixtures/sdk-model/params-models/${name}`, import.meta.url),
    ),
    'utf8',
  );

describe('a request names the params model of a model (param_model, F7)', () => {
  let model: ISdkModel;
  let files: readonly IOutputFile[];

  beforeAll(async () => {
    model = await buildShapeModel(
      readFixture('openapi.yml'),
      readFixture('stainless.yml').replace(/^targets:[\s\S]*$/mu, toShapeGoTarget(GoSurface.v2)),
    );
    files = await writeShapeSdk(createShapeWriter(), model);
  });

  /** Finds a struct a file declares. */
  const findStruct = (name: string): string | undefined =>
    new RegExp(`^type ${name} struct \\{[\\s\\S]*?^\\}`, 'mu').exec(
      files.find(({ path }) => path === 'card.go')?.content ?? '',
    )?.[0];

  it('in a field, in a list, inside an inline object and in a composed body', () => {
    expect(
      [
        'CardNewParams',
        'CardNewParamsExtras',
        'CardRenameParams',
        'CardAddTagParams',
        'CardParamParam',
      ].map(findStruct),
    ).toMatchSnapshot();
  });

  it('and a sample sends the fields of the params model', () => {
    const method = model.resources[0]?.methods.find(({ name }) => name === 'create');
    const sample =
      method === undefined
        ? undefined
        : createGoModule(new ModelNamingService()).codeSnippetService.renderMethodSnippets(model, {
            resourcePath: ['cards'],
            method,
          });

    expect(sample?.defaultSnippet).toContain(
      '\t\tCard: petstore.CardParamParam{\n\t\t\tToken: "token",\n\t\t},',
    );
  });

  it('in an SDK that vets', { timeout: goColdBuildTimeoutMs }, async () => {
    expect(files.length).toBeGreaterThan(0);
    await expect(
      checkShapeSdk(files, 'params_test.go', 'package petstore_test\n'),
    ).resolves.toEqual([]);
  });
});
