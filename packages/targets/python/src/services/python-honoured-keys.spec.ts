import { type IPythonTargetModel, type ISdkModel } from '@stainlex/sdk-model';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import {
  createTestPythonModule,
  graftWebhooks,
  skeletonFixtureDirectory,
} from './python-fixture.spec-support.js';

const webhooksFixture = fileURLToPath(
  new URL('../../../../conformance/fixtures/webhooks/', import.meta.url),
);

/** One honoured key: the Python target model it fills, with two values that must write different files. */
interface IHonouredKeyCase {
  readonly key: string;
  readonly first: Partial<IPythonTargetModel>;
  readonly second: Partial<IPythonTargetModel>;
  readonly usesWebhooks?: boolean;
  /** Whether every model lists its properties in reverse, all required, so an order the key changes shows. */
  readonly reversesProperties?: boolean;
}

const honouredKeyCases: readonly IHonouredKeyCase[] = [
  {
    key: 'targets.python.package_name',
    first: { packageName: 'acme' },
    second: { packageName: 'acme_two' },
  },
  {
    key: 'targets.python.project_name',
    first: { projectName: 'acme-sdk' },
    second: { projectName: 'acme-other' },
  },
  { key: 'targets.python.options.use_uv', first: { useUv: true }, second: { useUv: false } },
  {
    key: 'targets.python.options.python_version_range',
    first: { pythonVersionRange: '>=3.9' },
    second: { pythonVersionRange: '>=3.10' },
  },
  {
    key: 'settings.sort_schema_properties',
    first: { sortsSchemaProperties: true },
    second: { sortsSchemaProperties: false },
    reversesProperties: true,
  },
  {
    key: 'settings.python.license_classifier',
    first: { licenseClassifier: 'License :: OSI Approved :: MIT License' },
    second: { licenseClassifier: 'License :: Other/Proprietary License' },
  },
  {
    key: 'client_settings.python.default_http_limits.max_connections',
    first: { defaultHttpLimits: { maxConnections: 10 } },
    second: { defaultHttpLimits: { maxConnections: 11 } },
  },
  {
    key: 'client_settings.python.default_http_limits.max_keepalive_connections',
    first: { defaultHttpLimits: { maxKeepaliveConnections: 3 } },
    second: { defaultHttpLimits: { maxKeepaliveConnections: 4 } },
  },
  {
    key: 'client_settings.python.default_http_limits.keepalive_expiry',
    first: { defaultHttpLimits: { keepaliveExpiry: 5 } },
    second: { defaultHttpLimits: { keepaliveExpiry: 6 } },
  },
  {
    key: 'targets.python.options.standardwebhooks_extra_name',
    first: { standardwebhooksExtraName: 'webhooks' },
    second: { standardwebhooksExtraName: 'standard-webhooks' },
    usesWebhooks: true,
  },
];

describe('each Python key stainlex honours changes the generated output (F22, M5a task 430)', () => {
  let skeleton: ISdkModel;
  let webhooks: ISdkModel;

  beforeAll(async () => {
    skeleton = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
    webhooks = await buildFixtureModel(webhooksFixture, ['python']);
  });

  /** Writes the SDK and joins its files into one comparable text. */
  async function writeSdk(model: ISdkModel): Promise<string> {
    const files = await createTestPythonModule().pythonWriter.write(model, {
      generatorVersion: '0.0.0-test',
    });
    return files.map(({ path, content }) => `--- ${path}\n${content}`).join('\n');
  }

  it.each(honouredKeyCases)('$key', async ({ first, second, usesWebhooks, reversesProperties }) => {
    const modelWith = (options: Partial<IPythonTargetModel>): ISdkModel => {
      const grafted =
        usesWebhooks === true ? graftWebhooks(skeleton, webhooks, 'unused') : skeleton;
      const base =
        reversesProperties === true
          ? {
              ...grafted,
              models: grafted.models.map((definition) => ({
                ...definition,
                properties: [...definition.properties]
                  .reverse()
                  .map((property) => ({ ...property, isRequired: true })),
              })),
            }
          : grafted;
      return {
        ...base,
        pythonTarget: { target: 'python', packageName: 'acme', ...base.pythonTarget, ...options },
      };
    };

    expect(await writeSdk(modelWith(first))).not.toEqual(await writeSdk(modelWith(second)));
  });
});
