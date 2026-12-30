import { fileURLToPath } from 'node:url';

import {
  type ISdkModel,
  ModelNamingService,
  PrimitiveKind,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { GoNamingService } from '@stainlex/target-go/naming';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../../python/test/fixture-model.js';
import { buildCliWriteContext } from '../test-support/cli-write-context.spec-support.js';
import { CliCommandRenderer } from './cli-command-renderer.service.js';
import { CliFlagMapper } from './cli-flag-mapper.service.js';
import { CliHandlerRenderer } from './cli-handler-renderer.service.js';
import { CliResourceFileService } from './cli-resource-file.service.js';
import { CliTestFileService } from './cli-test-file.service.js';
import { CliTestValueService } from './cli-test-value.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/cli-commands/', import.meta.url),
);
const modelNamingService = new ModelNamingService();
const service = new CliTestFileService(
  new CliResourceFileService(
    new CliFlagMapper(modelNamingService),
    new CliCommandRenderer(),
    new CliHandlerRenderer(new GoNamingService(modelNamingService)),
  ),
  new CliTestValueService(),
  modelNamingService,
);
let model: ISdkModel;

beforeAll(async () => {
  model = await buildFixtureModel(fixtureDirectory, ['go', 'cli']);
});

/** One test function of a file, by its command's Go variable. */
function readTest(source: ISdkModel, fileStem: string, name: string): string {
  const file = service
    .buildFiles(buildCliWriteContext(source))
    .find(({ path }) => path === `pkg/cmd/${fileStem}_test.go`);
  const test = file?.content.split('\nfunc ').find((part) => part.startsWith(`${name}(`));
  if (test === undefined) {
    throw new Error(`no test ${name} in ${fileStem}_test.go`);
  }
  return test;
}

describe('CliTestFileService (M10 task 809)', () => {
  it('writes the tests of the orders commands', () => {
    const [orders] = service.buildFiles(buildCliWriteContext(model));

    expect(orders?.path).toBe('pkg/cmd/order_test.go');
    expect(orders?.content).toMatchSnapshot();
  });

  it('writes the same bytes on a second run (P3)', () => {
    const context = buildCliWriteContext(model);

    expect(service.buildFiles(context)).toEqual(service.buildFiles(context));
  });

  it('puts the credential flag first, and caps a paginated command', () => {
    expect(readTest(model, 'order', 'TestOrdersList')).toContain(
      '"--api-key", "My API Key",\n\t\t\t"orders", "list",\n\t\t\t"--max-items", "10",\n',
    );
  });

  it('pipes a JSON body and gives the rest as flags', () => {
    expect(readTest(model, 'order', 'TestOrdersUpdate')).toContain(
      'mocktest.RunWithInput(\n\t\t\tt,\n\t\t\t"{\\"name\\": \\"name\\"}",\n\t\t\t"--api-key", "My API Key",\n\t\t\t"orders", "update",\n\t\t\t"--order-id", "order_id",\n\t\t\t"--idempotency-key", "Idempotency-Key",\n\t\t)',
    );
    expect(readTest(model, 'v2only', 'TestV2OnlyUpload')).not.toContain('piping data');
    expect(readTest(model, 'order', 'TestOrdersRetrieve')).not.toContain('piping data');
  });

  it('checks the inner flags, then sets the fields through them', () => {
    const test = readTest(model, 'order', 'TestOrdersCreate');

    expect(test).toContain('requestflag.CheckInnerFlags(ordersCreate)');
    expect(test).toContain(
      '"--address.city", "city",\n\t\t\t"--address.lines", "lines",\n\t\t\t"--address.street", "street",\n',
    );
  });

  it('sends a file the runtime writes', () => {
    expect(readTest(model, 'v2only', 'TestV2OnlyUpload')).toContain('"--file", mocktest.File(t)');
  });

  it('never skips a test for the mock, and says why when the spec allows no value', () => {
    const files = service.buildFiles(buildCliWriteContext(model));
    expect(files.some(({ content }) => content.includes('t.Skip'))).toBe(false);

    const [orders, ...others] = model.resources;
    if (orders === undefined) {
      throw new Error('the fixture has no orders');
    }
    const impossible: ISdkModel = {
      ...model,
      resources: [
        {
          ...orders,
          methods: orders.methods
            .filter(({ name }) => name === 'retrieve')
            .map((method) => ({
              ...method,
              parameters: method.parameters.map((parameter) => ({
                ...parameter,
                type: {
                  kind: TypeReferenceKind.primitive,
                  primitive: PrimitiveKind.unknown,
                  format: null,
                  constraints: null,
                  isNullable: false,
                  isRecursionCut: true,
                },
              })),
            })),
        },
        ...others,
      ],
    };
    expect(readTest(impossible, 'order', 'TestOrdersRetrieve')).toMatch(
      /^\tt\.Skip\("skipped: order_id is .+"\)$/mu,
    );
  });

  it('skips the tests of a command whose method has a skip_test_reason, and imports what is left', () => {
    const skip = (names: readonly string[]): ISdkModel => ({
      ...model,
      resources: model.resources.map((resource) => ({
        ...resource,
        methods: resource.methods.map((method) => ({
          ...method,
          cliSkipTestReason:
            resource.name === 'orders' && (names.length === 0 || names.includes(method.name))
              ? 'needs a\n  "warehouse"'
              : null,
        })),
      })),
    });
    const skipLine = '{\n\tt.Skip("skipped: needs a \\"warehouse\\"")\n}';

    expect(readTest(skip(['create']), 'order', 'TestOrdersCreate')).toContain(skipLine);
    expect(readTest(skip(['create']), 'order', 'TestOrdersList')).not.toContain('t.Skip');
    const orders = service
      .buildFiles(buildCliWriteContext(skip([])))
      .find(({ path }) => path === 'pkg/cmd/order_test.go');
    expect(orders?.content).toContain('\nimport (\n\t"testing"\n)\n');
    expect(orders?.content).not.toContain('mocktest');
  });

  it('skips a test for an empty skip_test_reason, with no reason left hanging', () => {
    const [orders, ...others] = model.resources;
    const skipped: ISdkModel = {
      ...model,
      resources: [
        ...(orders === undefined
          ? []
          : [
              {
                ...orders,
                methods: orders.methods.map((method) => ({ ...method, cliSkipTestReason: '' })),
              },
            ]),
        ...others,
      ],
    };

    expect(readTest(skipped, 'order', 'TestOrdersList')).toContain('\tt.Skip("skipped")\n');
  });
});
