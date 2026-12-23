import { describe, expect, it } from 'vitest';

import { buildInlineSdkModel } from './sdk-model-build.spec-support.js';

/** A spec with one endpoint, enough for a config to build. */
const healthSpec = [
  'openapi: 3.0.3',
  'info: { title: Acme, version: 1.0.0 }',
  'paths:',
  '  /health:',
  '    get:',
  "      responses: { '200': { description: OK } }",
  '',
].join('\n');

/**
 * Writes a config with the given extra top-level and TypeScript target lines.
 *
 * @param topLevel - lines appended at the top level, such as a `readme:` block.
 * @param targetLines - lines under `targets.typescript`, each indented four spaces by the caller.
 */
function readmeConfig(topLevel: readonly string[], targetLines: readonly string[] = []): string {
  return [
    'organization: { name: acme }',
    'resources:',
    '  $client:',
    '    methods:',
    '      health: get /health',
    ...topLevel,
    'targets:',
    '  typescript:',
    '    package_name: acme',
    ...targetLines,
    '',
  ].join('\n');
}

describe('the README settings in the SDK model (F34, M2-Q31)', () => {
  it('attribution defaults to true', async () => {
    const { model } = await buildInlineSdkModel(healthSpec, readmeConfig([]));

    expect(model.readme.includeAttribution).toBe(true);
  });

  it('attribution false writes no attribution', async () => {
    const { model } = await buildInlineSdkModel(
      healthSpec,
      readmeConfig(['readme:', '  include_stainless_attribution: false']),
    );

    expect(model.readme.includeAttribution).toBe(false);
  });

  it('default_client_example_name renames the client', async () => {
    const { model } = await buildInlineSdkModel(
      healthSpec,
      readmeConfig(['client_settings:', '  default_client_example_name: acme']),
    );

    expect(model.readme.clientVariableName).toBe('acme');
  });

  it('the client variable is client when the config does not name it', async () => {
    const { model } = await buildInlineSdkModel(healthSpec, readmeConfig([]));

    expect(model.readme.clientVariableName).toBe('client');
  });

  it('carries the title and the screencast of the TypeScript target, or null', async () => {
    const set = await buildInlineSdkModel(
      healthSpec,
      readmeConfig(
        [],
        ['    readme_title: Acme API Library', '    screencast: https://acme.example/demo.mp4'],
      ),
    );
    const unset = await buildInlineSdkModel(healthSpec, readmeConfig([]));

    expect(set.model.readme).toMatchObject({
      title: 'Acme API Library',
      screencastUrl: 'https://acme.example/demo.mp4',
    });
    expect(unset.model.readme).toMatchObject({ title: null, screencastUrl: null });
  });

  it('carries the readme_title of the Python and Go targets, or null', async () => {
    const config = readmeConfig([]).replace(
      'targets:\n',
      'targets:\n  python:\n    readme_title: honcho-ai\n  go:\n    readme_title: acme-go\n',
    );
    const set = await buildInlineSdkModel(healthSpec, config);
    const unset = await buildInlineSdkModel(healthSpec, readmeConfig([]));

    expect(set.model.readme).toMatchObject({ pythonTitle: 'honcho-ai', goTitle: 'acme-go' });
    expect(unset.model.readme).toMatchObject({ pythonTitle: null, goTitle: null });
  });

  it('carries each example type in the schema order, with its property or option', async () => {
    const { model } = await buildInlineSdkModel(
      healthSpec,
      readmeConfig([
        'readme:',
        '  example_types:',
        '    enum: { type: model, model: cards.card, option: open }',
        '    object: { type: model, model: cards.card, property: id }',
      ]),
    );

    expect(model.readme.exampleTypes).toEqual([
      { kind: 'object', model: 'cards.card', property: 'id', option: null },
      { kind: 'enum', model: 'cards.card', property: null, option: 'open' },
    ]);
  });

  it('has no example types when the config sets none', async () => {
    const { model } = await buildInlineSdkModel(healthSpec, readmeConfig([]));

    expect(model.readme.exampleTypes).toEqual([]);
  });
});
