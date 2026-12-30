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
        'CardParam',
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
      '\t\tCard: petstore.CardParam{\n\t\t\tToken: "token",\n\t\t},',
    );
  });

  it('and a test the mock refuses for it is skipped with the reason, the others are not', () => {
    const tests = files.find(({ path }) => path === 'card_test.go')?.content ?? '';
    const reason =
      'the operation is one that sends CardParam (param_model), where the spec, which the mock reads, asks for Card';

    expect([...tests.matchAll(/t\.Skip\("skipped: (.*)"\)/gu)].map(([, text]) => text)).toEqual([
      reason,
      reason,
    ]);
    expect(tests).toContain('Token: "token"');
  });

  it('in an SDK that vets', { timeout: goColdBuildTimeoutMs }, async () => {
    expect(files.length).toBeGreaterThan(0);
    await expect(
      checkShapeSdk(files, 'params_test.go', 'package petstore_test\n'),
    ).resolves.toEqual([]);
  });
});

/** A body sent whole: as the response model, whose own params form then takes `CardParam`, or as the params model. */
const wholeBodyCases = [
  [
    'Card',
    'CardParamParam',
    'Card: petstore.CardParam{\n\t\t\t\tID:     "id",\n\t\t\t\tNumber: "number",\n\t\t\t},',
  ],
  ['CardParam', 'CardParam', 'CardParam: petstore.CardParam{\n\t\t\t\tToken: "token",\n\t\t\t},'],
] as const;

describe('the name of a params model, beside a body sent whole', () => {
  it.each(wholeBodyCases)(
    'with a body of %s is %s, in the SDK and in a sample alike',
    { timeout: goColdBuildTimeoutMs },
    async (bodyModel, typeName, wholeBody) => {
      const spec = readFixture('openapi.yml').replace(
        / {12}schema:\n {14}type: object\n {14}properties:\n {16}reason:\n {18}type: string\n/u,
        `            schema:\n              $ref: '#/components/schemas/${bodyModel}'\n`,
      );
      const model = await buildShapeModel(
        spec,
        readFixture('stainless.yml').replace(/^targets:[\s\S]*$/mu, toShapeGoTarget(GoSurface.v2)),
      );
      const files = await writeShapeSdk(createShapeWriter(), model);
      const { codeSnippetService } = createGoModule(new ModelNamingService());
      const samples = (model.resources[0]?.methods ?? [])
        .filter(({ name }) => ['create', 'freeze'].includes(name))
        .map((method) => ({
          path: `samples/${method.name}/main.go`,
          content: `${
            codeSnippetService.renderMethodSnippets(model, { resourcePath: ['cards'], method })
              ?.defaultSnippet ?? ''
          }\n`,
        }));

      const { warnings } = createShapeWriter().inspect(model);

      expect(spec).not.toBe(readFixture('openapi.yml'));
      expect(
        warnings.filter(({ description }) => description.includes('left out of the test')),
      ).toEqual([]);
      expect(files.find(({ path }) => path === 'card.go')?.content).toMatch(
        new RegExp(`^\\tCard +${typeName} `, 'mu'),
      );
      expect(samples.map(({ content }) => content).join('')).toContain(
        `Card: petstore.${typeName}{\n\t\t\tToken: "token",`,
      );
      expect(samples.map(({ content }) => content).join('')).toContain(wholeBody);
      await expect(
        checkShapeSdk([...files, ...samples], 'params_test.go', 'package petstore_test\n'),
      ).resolves.toEqual([]);
    },
  );

  it(
    'takes the suffix when an inline object of another model has the name',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      const spec = readFixture('openapi.yml')
        .replaceAll('CardParam', 'PersonBadgeParam')
        .replace(
          '    PersonParam:\n      type: object\n      required: [fullName]\n      properties:\n',
          '    PersonParam:\n      type: object\n      properties: {}\n    Unused:\n      type: object\n      properties:\n',
        )
        .replace(
          '    Person:\n      type: object\n      required: [name]\n      properties:\n',
          '    Person:\n      type: object\n      required: [name]\n      properties:\n        badge:\n          type: object\n          properties:\n            color:\n              type: string\n',
        );
      const config = readFixture('stainless.yml')
        .replaceAll('card_param', 'person_badge_param')
        .replaceAll('CardParam', 'PersonBadgeParam')
        .replace(/^targets:[\s\S]*$/mu, toShapeGoTarget(GoSurface.v2));
      const files = await writeShapeSdk(createShapeWriter(), await buildShapeModel(spec, config));

      expect(files.find(({ path }) => path === 'card.go')?.content).toMatch(
        /^\tCard +PersonBadgeParamParam /mu,
      );
      await expect(
        checkShapeSdk(files, 'params_test.go', 'package petstore_test\n'),
      ).resolves.toEqual([]);
    },
  );
});
