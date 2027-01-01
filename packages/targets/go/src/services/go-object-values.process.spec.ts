import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { ISdkModel } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { GoSurface } from '../enums/go-surface.enum.js';
import {
  buildShapeModel,
  checkShapeSdk,
  createShapeWriter,
  toShapeGoTarget,
  writeShapeSdk,
} from '../test-support/go-shape-sdk.spec-support.js';

/** Reads a file of the bookings fixture, which the end-to-end suite runs against the mock server too. */
const readFixture = (name: string): string =>
  readFileSync(
    fileURLToPath(
      new URL(`../../../../../test/fixtures/go-object-values/${name}`, import.meta.url),
    ),
    'utf8',
  );

/** Builds the bookings model on a surface, its spec edited when a case says so. */
const buildBookings = (surface: GoSurface, spec = readFixture('openapi.yml')): Promise<ISdkModel> =>
  buildShapeModel(
    spec,
    readFixture('stainlex.yml').replace(/^targets:[\s\S]*$/mu, toShapeGoTarget(surface)),
  );

/** The calls a written test file makes, each from its line to the end of the call. */
const listCalls = (files: readonly IOutputFile[], path: string): string => {
  const content = files.find((file) => file.path === path)?.content ?? '';
  return [...content.matchAll(/^\t(?:\w+, )?err := client\.[\s\S]*?^\t(?=if err)/gmu)]
    .map(([call]) => call)
    .join('\n');
};

describe.each([GoSurface.v1, GoSurface.v2])(
  'the values of the generated Go tests on %s',
  (surface) => {
    const goWriter = createShapeWriter();
    let model: ISdkModel;
    let files: readonly IOutputFile[];

    beforeAll(async () => {
      model = await buildBookings(surface);
      files = await writeShapeSdk(goWriter, model);
    });

    it('writes objects, lists, enums, maps and dates, nested ones too, and skips no test', () => {
      const tests = files.filter(({ path }) => path.endsWith('_test.go'));

      expect(listCalls(files, 'booking_test.go')).toMatchSnapshot();
      expect(tests.length).toBeGreaterThan(0);
      expect(tests.filter(({ content }) => content.includes('t.Skip('))).toEqual([]);
    });

    it('leaves only the field that would never end out of a nested object, and warns of it', () => {
      const warnings = goWriter
        .inspect(model)
        .warnings.filter(({ code }) => code === 'Test/ValueOmitted');

      expect(warnings.map(({ description }) => description)).toEqual([
        'method bookings.create: parent is left out of the test with optional params: a value with no finite value, such as a model that contains itself',
      ]);
    });

    it('writes the same values of a README example in the usage test', () => {
      expect(listCalls(files, 'usage_test.go')).toMatchSnapshot();
    });

    it(
      'writes tests that vet, formatted as gofmt formats them',
      { timeout: goColdBuildTimeoutMs },
      async () => {
        expect(files.length).toBeGreaterThan(0);
        await expect(
          checkShapeSdk(files, 'values_test.go', 'package petstore_test\n'),
        ).resolves.toEqual([]);
      },
    );

    it('skips the test of a required object no value satisfies, and still writes the SDK', async () => {
      const spec = readFixture('openapi.yml').replace('minLength: 6', 'minLength: 6, maxLength: 2');
      const unsatisfiable = await buildBookings(surface, spec);
      const written = await writeShapeSdk(goWriter, unsatisfiable);
      const tests = written.find(({ path }) => path === 'booking_test.go')?.content ?? '';

      expect(goWriter.inspect(unsatisfiable).shapes).toEqual([]);
      expect([...tests.matchAll(/t\.Skip\("skipped: (\w+) is (.*)"\)/gu)]).toHaveLength(4);
      expect(tests).toContain('func TestBookingListWithOptionalParams(');
    });

    it('skips the test of an operation no mock answers with success, as the other targets do, and warns once', async () => {
      const [successful = '', lastOperation = ''] = readFixture('openapi.yml').split(
        /(?=operationId: addGuests)/u,
      );
      const failing = await buildBookings(
        surface,
        `${successful}${lastOperation.replace("'200'", "'404'")}`,
      );
      const written = await writeShapeSdk(goWriter, failing);
      const tests = written.find(({ path }) => path === 'booking_test.go')?.content ?? '';
      const reason = 'the operation is declared with no success response, so no mock answers it';

      expect([...tests.matchAll(/t\.Skip\("(.*)"\)/gu)].map(([, text]) => text)).toEqual([
        `skipped: ${reason}`,
      ]);
      expect(goWriter.inspect(failing).warnings.map(({ description }) => description)).toContain(
        `method bookings.add_guests: the test is generated as skipped: ${reason}`,
      );
    });

    it('skips the tests of a method with a skip_test_reason, for the reason alone', async () => {
      const spec = readFixture('openapi.yml').replace('minLength: 6', 'minLength: 6, maxLength: 2');
      const config = readFixture('stainlex.yml')
        .replace(/^targets:[\s\S]*$/mu, toShapeGoTarget(surface))
        .replace(
          'create: post /bookings',
          'create: { endpoint: post /bookings, skip_test_reason: "needs a\\n  \\"room\\"" }',
        );
      const skipped = await buildShapeModel(spec, config);
      const written = await writeShapeSdk(goWriter, skipped);
      const skipLine = '\tt.Skip("skipped: needs a \\"room\\"")\n';
      const readTest = (path: string, name: string): string =>
        written
          .find((file) => file.path === path)
          ?.content.split('\nfunc ')
          .find((test) => test.startsWith(name)) ?? '';

      expect(readTest('booking_test.go', 'TestBookingNew')).toContain(skipLine);
      expect(readTest('usage_test.go', 'TestUsage')).toContain(skipLine);
      expect(readTest('booking_test.go', 'TestBookingList')).not.toContain('t.Skip(');
      expect(
        goWriter
          .inspect(skipped)
          .warnings.filter(({ code }) => code === 'Test/ValueOmitted')
          .map(({ description }) => description.split(':')[0]),
      ).toEqual([
        'method bookings.add_guests',
        'method bookings.confirm',
        'method bookings.replace',
      ]);
    });

    it('fills a field of a required object that Go would not send, and sends different items', () => {
      expect(listCalls(files, 'setting_test.go')).toMatchSnapshot();
    });

    it.runIf(surface === GoSurface.v2)(
      'skips the test of a required object with nothing a call can set, as version 2 alone writes one',
      async () => {
        const spec = readFixture('openapi.yml').replace(
          '      type: object\n      properties:\n        theme: { type: string }\n        size: { type: integer }\n',
          '      type: object\n      required: [kind]\n      properties:\n        kind: { type: string, enum: [fixed], x-stainless-const: true }\n',
        );
        const written = await writeShapeSdk(goWriter, await buildBookings(surface, spec));

        expect(spec).not.toBe(readFixture('openapi.yml'));
        expect(written.map(({ path }) => path)).toContain('setting.go');
        expect(written.find(({ path }) => path === 'setting_test.go')?.content).toContain(
          't.Skip("skipped: options is an object of zero values alone, which the SDK does not send")',
        );
      },
    );

    it(
      'skips the test of a body with a field no value satisfies, and still builds its method',
      { timeout: goColdBuildTimeoutMs },
      async () => {
        const spec = readFixture('openapi.yml')
          .replace(
            '        id: { type: string, readOnly: true }\n',
            (line) => `${line}        code: { type: string, pattern: '^(?=.*[0-9])[a-z]+$' }\n`,
          )
          .replace('required: [id, guest, starts_at]', 'required: [id, guest, starts_at, code]');
        const impossible = await buildBookings(surface, spec);
        const written = await writeShapeSdk(goWriter, impossible);
        const tests = written.find(({ path }) => path === 'booking_test.go')?.content ?? '';

        expect(goWriter.inspect(impossible).shapes).toEqual([]);
        expect(written.find(({ path }) => path === 'booking.go')?.content).toContain(') Replace(');
        expect([...tests.matchAll(/t\.Skip\("skipped: code is /gu)]).toHaveLength(2);
        await expect(
          checkShapeSdk(written, 'values_test.go', 'package petstore_test\n'),
        ).resolves.toEqual([]);
      },
    );

    it('warns once of a value left out of a method, wherever it is met', async () => {
      const spec = readFixture('openapi.yml').replace(
        "category: { $ref: '#/components/schemas/Category' }",
        "category: { $ref: '#/components/schemas/Category' }\n                old_category: { $ref: '#/components/schemas/Category' }",
      );
      const twice = goWriter
        .inspect(await buildBookings(surface, spec))
        .warnings.filter(({ code }) => code === 'Test/ValueOmitted');

      expect(spec).not.toBe(readFixture('openapi.yml'));
      expect(twice).toHaveLength(1);
    });

    it('skips a test for an empty skip_test_reason, with no reason left hanging', async () => {
      const config = readFixture('stainlex.yml')
        .replace(/^targets:[\s\S]*$/mu, toShapeGoTarget(surface))
        .replace('list: get /bookings', "list: { endpoint: get /bookings, skip_test_reason: '' }");
      const written = await writeShapeSdk(
        goWriter,
        await buildShapeModel(readFixture('openapi.yml'), config),
      );

      expect(written.find(({ path }) => path === 'booking_test.go')?.content).toContain(
        '\tt.Skip("skipped")\n',
      );
    });
  },
);

describe('the value of a union of primitives, which v1 alone writes in a request', () => {
  it(
    'is the shared type that carries it, and vets',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      const spec = readFixture('openapi.yml')
        .replace(
          'price: { type: number }',
          "price: { $ref: '#/components/schemas/Amount' }\n        is_paid: { type: boolean }",
        )
        .replace(
          '  schemas:\n',
          '  schemas:\n    Amount: { oneOf: [{ type: integer }, { type: string }] }\n',
        );
      const config = readFixture('stainlex.yml')
        .replace('    models:\n', "    models:\n      amount: '#/components/schemas/Amount'\n")
        .replace(/^targets:[\s\S]*$/mu, toShapeGoTarget(GoSurface.v1));
      const goWriter = createShapeWriter();
      const files = await writeShapeSdk(goWriter, await buildShapeModel(spec, config));

      expect(listCalls(files, 'booking_test.go')).toContain(
        'petstore.F[petstore.AmountUnionParam](shared.UnionInt(0))',
      );
      await expect(
        checkShapeSdk(files, 'values_test.go', 'package petstore_test\n'),
      ).resolves.toEqual([]);
    },
  );
});
