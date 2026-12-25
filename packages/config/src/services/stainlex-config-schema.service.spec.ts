import { Ajv } from 'ajv';
import { describe, expect, it } from 'vitest';

import { configSchemaUrl } from '../constants/config-schema-url.constant.js';
import type { IStainlexConfigSchemaNode } from '../interfaces/i-stainlex-config-schema-node.js';
import type { IStainlexKeySet } from '../interfaces/i-stainlex-key-set.js';
import { stainlessConfigSchema } from '../schemas/stainless-config.schema.js';
import { KeyPathService } from './key-path.service.js';
import { StainlexConfigSchemaService } from './stainlex-config-schema.service.js';

const fakeKeySet: IStainlexKeySet = {
  feature: 'F99',
  keys: [
    {
      keyPattern: 'client_settings.fake_flag',
      schema: { type: 'boolean', description: 'A spec-only flag.' },
      isHonoured: true,
    },
    {
      keyPattern: 'fake_tools[].name',
      schema: { type: 'string', description: 'A spec-only tool name.' },
      isHonoured: true,
    },
    {
      keyPattern: 'resources.*.fake_note',
      schema: { type: 'string', description: 'A spec-only resource note.' },
      isHonoured: false,
    },
    {
      keyPattern: 'fake_map.*.depth',
      schema: { type: 'integer', description: 'A spec-only map entry depth.' },
      isHonoured: true,
    },
  ],
};

/** Composes the schema from the given key sets, over the real Stainless schema. */
function compose(keySets: readonly IStainlexKeySet[]): IStainlexConfigSchemaNode {
  return new StainlexConfigSchemaService(
    stainlessConfigSchema,
    keySets,
    new KeyPathService(),
  ).compose();
}

describe('StainlexConfigSchemaService', () => {
  it('places a fragment at a nested path', () => {
    const schema = compose([fakeKeySet]);

    expect(schema.properties).toMatchObject({
      client_settings: {
        properties: { fake_flag: { type: 'boolean', description: 'A spec-only flag.' } },
      },
      fake_tools: { type: 'array', items: { properties: { name: { type: 'string' } } } },
    });
  });

  it('places a fragment under a map entry', () => {
    const schema = compose([fakeKeySet]);

    expect(schema.properties).toMatchObject({
      fake_map: { additionalProperties: { properties: { depth: { type: 'integer' } } } },
    });
    expect(schema.$defs).toMatchObject({
      resource: { properties: { fake_note: { type: 'string' } } },
    });
  });

  it('leaves the Stainless schema unchanged', () => {
    const before = structuredClone(stainlessConfigSchema);

    compose([fakeKeySet]);

    expect(stainlessConfigSchema).toEqual(before);
    expect(compose([])).toEqual({ ...before, $id: configSchemaUrl, title: 'stainlex.yml' });
  });

  it('carries the stainlex id and title', () => {
    const schema = compose([]);

    expect(schema.$id).toBe('https://stainlex.dev/schema/stainlex.json');
    expect(schema.title).toBe('stainlex.yml');
  });

  it('validates a composed key and still accepts an unknown key', () => {
    const validate = new Ajv({ allErrors: true, allowUnionTypes: true }).compile(
      compose([fakeKeySet]),
    );
    const organization = { name: 'acme' };

    expect(validate({ organization, client_settings: { fake_flag: true } })).toBe(true);
    expect(validate({ organization, client_settings: { fake_flag: 'yes' } })).toBe(false);
    expect(validate({ organization, fake_tools: [{ name: 3 }] })).toBe(false);
    expect(validate({ organization, something_else: 1 })).toBe(true);
  });

  it('keeps a child fragment when its parent is registered after it, and in either order', () => {
    const parent = { keyPattern: 'mcp.tools', schema: { type: 'array' }, isHonoured: true };
    const child = { keyPattern: 'mcp.tools[].name', schema: { type: 'string' }, isHonoured: true };
    const expected = {
      mcp: {
        properties: {
          tools: { type: 'array', items: { properties: { name: { type: 'string' } } } },
        },
      },
    };

    for (const keys of [
      [parent, child],
      [child, parent],
    ]) {
      const schema = compose([{ feature: 'F99', keys }]);

      expect(schema.properties).toMatchObject(expected);
    }
  });

  it('never mutates the fragments a feature registers', () => {
    const parent = { keyPattern: 'mcp.tools', schema: { type: 'array' }, isHonoured: true };
    const child = { keyPattern: 'mcp.tools[].name', schema: { type: 'string' }, isHonoured: true };

    compose([{ feature: 'F99', keys: [parent, child] }]);

    expect(parent.schema).toEqual({ type: 'array' });
    expect(child.schema).toEqual({ type: 'string' });
  });
});
