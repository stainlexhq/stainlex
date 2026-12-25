import { KeyPathService, stainlessConfigSchema } from '@stainlex/config';
import { Ajv } from 'ajv';
import { describe, expect, it } from 'vitest';

import { ConfigSchemaPathService } from './config-schema-path.service.js';

const configSchemaPathService = new ConfigSchemaPathService(new KeyPathService());
const configSchemaDefinitions: unknown = stainlessConfigSchema.$defs;

/** Compiles a subtree on its own, as `stainlex explain <key>` publishes it, with the config module's Ajv options. */
function compiles(subtree: object): boolean {
  new Ajv({ allErrors: true, allowUnionTypes: true }).compile(subtree);
  return true;
}

describe('ConfigSchemaPathService (M11 task 846)', () => {
  it('returns the organization.name subtree with its description', () => {
    expect(
      configSchemaPathService.resolveSubtree(stainlessConfigSchema, 'organization.name'),
    ).toEqual({
      type: 'string',
      description: 'The lowercase organisation name; the client name defaults to it.',
    });
    expect(
      configSchemaPathService.resolveDescription(stainlessConfigSchema, 'organization.name'),
    ).toBe('The lowercase organisation name; the client name defaults to it.');
  });

  it('follows a resources.*.methods ref and keeps $defs so the subtree compiles with Ajv', () => {
    const methods = configSchemaPathService.resolveSubtree(
      stainlessConfigSchema,
      'resources.*.methods',
    );
    const resource = configSchemaPathService.resolveSubtree(stainlessConfigSchema, 'resources.*');
    const namedResourceMethods = configSchemaPathService.resolveSubtree(
      stainlessConfigSchema,
      'resources.pets.methods',
    );

    expect(
      configSchemaPathService.resolveDescription(stainlessConfigSchema, 'resources.*.methods'),
    ).toBe('The resource methods.');
    expect(namedResourceMethods).toEqual(methods);
    expect(resource).toMatchObject({
      $ref: '#/$defs/resource',
      $defs: configSchemaDefinitions,
    });
    expect(compiles(methods ?? {})).toBe(true);
    expect(compiles(resource ?? {})).toBe(true);
  });

  it('follows [] into pagination items', () => {
    const name = configSchemaPathService.resolveSubtree(stainlessConfigSchema, 'pagination[].name');

    expect(name).not.toBeNull();
    expect(
      configSchemaPathService.resolveSubtree(stainlessConfigSchema, 'pagination[0].name'),
    ).toEqual(name);
    expect(
      configSchemaPathService.resolveSubtree(stainlessConfigSchema, 'pagination[]'),
    ).toMatchObject({ type: 'object' });
  });

  it('returns null for an undocumented key', () => {
    expect(
      configSchemaPathService.resolveSubtree(stainlessConfigSchema, 'organization.nmae'),
    ).toBeNull();
    expect(
      configSchemaPathService.resolveSubtree(stainlessConfigSchema, 'client_setings'),
    ).toBeNull();
    expect(
      configSchemaPathService.resolveDescription(stainlessConfigSchema, 'client_setings'),
    ).toBeNull();
  });
});
