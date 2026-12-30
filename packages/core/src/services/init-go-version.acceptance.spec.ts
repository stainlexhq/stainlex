import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { FailOnThreshold } from '@stainlex/diagnostics';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createStainlexCore } from '../core.module.js';

/** An API with a component whose name the Go SDK uses itself. */
const spec = [
  'openapi: 3.1.0',
  'info: { title: Acme, version: 1.0.0 }',
  'servers: [{ url: https://api.acme.example }]',
  'paths:',
  '  /errors/{id}:',
  '    get:',
  '      parameters: [{ name: id, in: path, required: true, schema: { type: string } }]',
  '      responses:',
  "        '200':",
  '          description: ok',
  "          content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } }",
  'components:',
  '  schemas:',
  '    Error: { type: object, properties: { id: { type: string } } }',
  '',
].join('\n');

/** A Stainless project whose Go SDK has users on version 1, as its config names none. */
const stainlessConfig = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'targets:',
  '  go: { package_name: acme, options: { go_module_path_override: example.invalid/acme } }',
  'resources:',
  '  errors:',
  '    models: { error: "#/components/schemas/Error" }',
  '    methods:',
  '      retrieve: get /errors/{id}',
  '',
].join('\n');

describe('the version of the Go SDK that init sets', () => {
  let directory = '';

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'stainlex-init-go-version-'));
    writeFileSync(join(directory, 'openapi.yml'), spec);
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  /** Runs `init` on the project, and reads the config it leaves. */
  async function initProject(targets: string[]): Promise<string> {
    await createStainlexCore({
      clock: { now: () => new Date(0) },
      random: { nextFloat: () => 0.5 },
    }).init({
      startDirectory: directory,
      configOverride: null,
      specOverrides: ['openapi.yml'],
      isVerbose: false,
      allowRemoteRefs: false,
      failOn: FailOnThreshold.error,
      isTestStepSkipped: true,
      isIntegrating: false,
      isPushing: false,
      isResuming: false,
      targets,
      org: null,
      from: null,
      apiName: null,
      isDirtyAllowed: true,
    });
    return readFileSync(join(directory, 'stainlex.yml'), 'utf8');
  }

  it('is 2 for a new project, and for one that comes from Speakeasy, with no model named as the SDK names its own', async () => {
    const isImport = [false, true];
    for (const isImported of isImport) {
      rmSync(join(directory, 'stainlex.yml'), { force: true });
      rmSync(join(directory, '.stainlex'), { recursive: true, force: true });
      if (isImported) {
        mkdirSync(join(directory, '.speakeasy'));
        writeFileSync(
          join(directory, '.speakeasy', 'gen.yaml'),
          'configVersion: 2.0.0\ngeneration: { sdkClassName: Acme }\ngo: { version: 0.1.0, packageName: github.com/acme/acme-go }\n',
        );
      }

      const config = await initProject(isImported ? [] : ['go']);

      expect(config).toContain('enable_v2: true');
      expect(config).toContain('error_model: "#/components/schemas/Error"');
    }
  });

  it('is what the config says for a project that comes from Stainless, byte for byte', async () => {
    writeFileSync(join(directory, 'stainless.yml'), stainlessConfig);

    const config = await initProject([]);

    expect(config).not.toContain('enable_v2');
    expect(config).toContain('models: { error: "#/components/schemas/Error" }');
  });
});
