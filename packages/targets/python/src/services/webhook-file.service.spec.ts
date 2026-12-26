import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type ISdkModel, WebhookKeyEncoding } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import {
  createTestPythonModule,
  graftWebhooks,
  skeletonFixtureDirectory,
} from './python-fixture.spec-support.js';

const conformanceFixtures = fileURLToPath(
  new URL('../../../../conformance/fixtures/', import.meta.url),
);

describe('the written webhooks resource and its refusals (M5a task 416)', () => {
  let skeleton: ISdkModel;
  let webhooksFixture: ISdkModel;
  let websocketFixture: ISdkModel;

  beforeAll(async () => {
    skeleton = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
    webhooksFixture = await buildFixtureModel(join(conformanceFixtures, 'webhooks'), ['python']);
    websocketFixture = await buildFixtureModel(join(conformanceFixtures, 'websocket'), ['python']);
  });

  /** The descriptions and owners of the shapes the writer finds. */
  function inspectShapes(model: ISdkModel): string[] {
    return createTestPythonModule()
      .pythonWriter.inspect(model)
      .shapes.map(({ description, owner }) => `${owner}: ${description}`);
  }

  it('refuses an unset standardwebhooks_extra_name, naming the key and phase 3', () => {
    const shapes = inspectShapes(graftWebhooks(skeleton, webhooksFixture, undefined));

    expect(shapes).toEqual([
      expect.stringMatching(
        /^phase 4, re-check on new evidence: resource webhooks: targets\.python\.options\.standardwebhooks_extra_name is not set/,
      ),
    ]);
  });

  it('refuses a second webhook-unwrap method, an unverified one and a utf-8 key', () => {
    const grafted = graftWebhooks(skeleton, webhooksFixture, 'webhooks');
    const [resource] = grafted.resources;
    const all = webhooksFixture.resources.find(({ name }) => name === 'webhooks');
    if (resource === undefined || all === undefined) {
      throw new Error('the fixtures have a webhooks resource');
    }
    const shapes = inspectShapes({
      ...grafted,
      resources: [{ ...resource, webhookUnwrapMethods: all.webhookUnwrapMethods }],
    });

    expect(shapes).toEqual([expect.stringContaining('more than one webhook-unwrap method')]);
    const unverified = all.webhookUnwrapMethods.filter(({ key }) => key === null);
    expect(
      inspectShapes({
        ...grafted,
        resources: [{ ...resource, webhookUnwrapMethods: unverified }],
      }),
    ).toContainEqual(expect.stringContaining('a webhook-unwrap method with no key'));
    const utf8 = all.webhookUnwrapMethods.filter(
      ({ key }) => key?.encoding === WebhookKeyEncoding.utf8,
    );
    expect(
      inspectShapes({ ...grafted, resources: [{ ...resource, webhookUnwrapMethods: utf8 }] }),
    ).toContainEqual(expect.stringContaining('a utf-8 webhook key'));
  });

  it('refuses a WebSocket method as not yet written, owned by phase 3', () => {
    const shapes = inspectShapes({
      ...skeleton,
      resources: websocketFixture.resources,
    });

    expect(shapes).toContainEqual(
      expect.stringMatching(
        /^phase 4, re-check on new evidence: websocket method realtime\.connect: not written yet/,
      ),
    );
  });

  it('names the extra and the install hint after standardwebhooks_extra_name', async () => {
    const model = graftWebhooks(skeleton, webhooksFixture, 'signing');

    const files = await createTestPythonModule().pythonWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    const read = (path: string): string => files.find((file) => file.path === path)?.content ?? '';

    expect(read('pyproject.toml')).toContain('signing = ["standardwebhooks >= 1.0.1, < 2"]');
    expect(read('pyproject.toml')).not.toContain('webhooks = [');
    expect(read('src/acme/resources/webhooks.py')).toContain('acme-sdk[signing]');
  });

  it('lists the standardwebhooks dev dependency in the Rye form only', async () => {
    const rye = graftWebhooks(skeleton, webhooksFixture, 'webhooks');
    const uv = { ...rye, pythonTarget: rye.pythonTarget && { ...rye.pythonTarget, useUv: true } };
    const { pythonWriter } = createTestPythonModule();

    const files = await pythonWriter.write(uv, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    const pyproject = files.find((file) => file.path === 'pyproject.toml')?.content ?? '';

    expect(pyproject).toContain('[tool.uv]');
    expect(pyproject).not.toContain('"standardwebhooks",');
  });

  it('writes a verified webhook method with its extra, key option and event union', async () => {
    const model = graftWebhooks(skeleton, webhooksFixture, 'webhooks');
    const { pythonWriter } = createTestPythonModule();

    expect(pythonWriter.inspect(model).shapes).toEqual([]);

    const files = await pythonWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    const read = (path: string): string => files.find((file) => file.path === path)?.content ?? '';

    expect(read('pyproject.toml')).toContain('webhooks = ["standardwebhooks >= 1.0.1, < 2"]');
    expect(read('pyproject.toml')).toContain(
      '    "pytest-xdist>=3.6.1",\n    "standardwebhooks",\n]',
    );
    expect(read('src/acme/resources/webhooks.py')).toMatchSnapshot();
    expect(read('src/acme/types/parsed_webhook_event.py')).toMatchSnapshot();
    const client = read('src/acme/_client.py');
    expect(client).toContain('webhook_secret: str | None');
    expect(client).toContain('def webhooks(self) -> WebhooksResource:');
    expect(client).toContain('def webhooks(self) -> AsyncWebhooksResource:');
    expect(client).toContain('os.environ.get("CONFORMANCE_WEBHOOK_SECRET")');
    expect(client).toContain('return {"Authorization": f"Bearer {api_key}"}');
  });
});
