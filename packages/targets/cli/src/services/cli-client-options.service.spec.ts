import { fileURLToPath } from 'node:url';

import { type ISdkModel, ModelNamingService, PrimitiveKind } from '@stainlex/sdk-model';
import { GoNamingService } from '@stainlex/target-go/naming';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../../python/test/fixture-model.js';
import { buildCliWriteContext } from '../test-support/cli-write-context.spec-support.js';
import { CliClientOptionsService } from './cli-client-options.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/cli/', import.meta.url),
);
const service = new CliClientOptionsService(new GoNamingService(new ModelNamingService()));
let model: ISdkModel;

beforeAll(async () => {
  model = await buildFixtureModel(fixtureDirectory, ['go', 'cli']);
});

/** Writes the file of the fixture with its client changed. */
function build(changes: Partial<ISdkModel['client']> = {}): string {
  const changed = { ...model, client: { ...model.client, ...changes } };
  return service.buildFile(buildCliWriteContext(changed)).content;
}

describe('CliClientOptionsService (M10 task 799)', () => {
  it('writes the environments and options of the CLI fixture', () => {
    expect(service.buildFile(buildCliWriteContext(model)).path).toBe('pkg/cmd/clientoptions.go');
    expect(build()).toMatchSnapshot();
  });

  it("names the flag and the variable for each option the Go SDK's errors name (M10 task 825)", () => {
    const [option] = model.client.options;
    if (option === undefined) {
      throw new Error('the CLI fixture has no client option');
    }
    const content = build({
      options: [
        { ...option, name: 'token', environmentVariable: null },
        { ...option, name: 'token_id', environmentVariable: 'ACME_TOKEN_ID' },
      ],
    });
    const longer = content.indexOf('"option.WithTokenID", "--token-id (or ACME_TOKEN_ID)",');

    expect(longer).toBeGreaterThan(0);
    // The replacer takes the first that fits, so the name another one starts with comes last.
    expect(content.indexOf('"option.WithToken", "--token",')).toBeGreaterThan(longer);
  });

  it('leaves the X-Stainless headers out when the client omits them', () => {
    expect(build()).toContain('const sendsStainlessHeaders = true\n');
    expect(build({ isStainlessHeadersOmitted: true })).toContain(
      'const sendsStainlessHeaders = false\n',
    );
  });

  it('reads an option through its flag, whatever the flag had to be named', () => {
    const [option] = model.client.options;
    if (option === undefined) {
      throw new Error('the CLI fixture has no client option');
    }
    const content = build({ options: [{ ...option, name: 'debug' }] });

    expect(content).toContain('root.String("client-debug"); value != ""');
    expect(content).toContain('option.WithDebug(value)');
  });

  it('writes a number and a boolean as text, and sets them only when given', () => {
    const [option] = model.client.options;
    if (option === undefined) {
      throw new Error('the CLI fixture has no client option');
    }
    const content = build({
      environments: model.client.environments.slice(0, 1),
      options: [
        { ...option, name: 'region_id', type: PrimitiveKind.integer },
        { ...option, name: 'is_test', type: PrimitiveKind.boolean },
      ],
    });

    expect(content).toContain('import (\n\t"strconv"\n\t"strings"\n\n');
    expect(content).toContain('if root.IsSet("region-id") {');
    expect(content).toContain('strconv.FormatInt(root.Int64("region-id"), 10)');
    expect(content).toContain('strconv.FormatBool(root.Bool("is-test"))');
    expect(content).not.toContain('switch');
  });
});
