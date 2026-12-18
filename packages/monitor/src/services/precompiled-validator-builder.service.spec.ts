import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

import type { IAjvRuntimeHelpers } from '../interfaces/i-ajv-runtime-helpers.js';
import type { IMonitorDataModule } from '../interfaces/i-monitor-data-module.js';
import type { IPrecompiledValidators } from '../interfaces/i-precompiled-validators.js';
import type { IResolvedResponseSchema } from '../interfaces/i-resolved-response-schema.js';
import { PrecompiledValidatorBuilderService } from './precompiled-validator-builder.service.js';

/**
 * Stand-ins for the helpers a runtime entry passes in: code points, and JSON equality, which is all a schema's constants
 * need. The real ones are bundled and proved in `@stainlex/monitor-runners`.
 */
const helpers: IAjvRuntimeHelpers = {
  ucs2length: (text) => [...text].length,
  equal: (left, right) => JSON.stringify(left) === JSON.stringify(right),
};

/** A 3.0 response schema that reaches both Ajv helpers: `maxLength` and an `enum` of objects. */
const cardSchema: IResolvedResponseSchema = {
  pointer: '/paths/~1cards/get/responses/200/content/application~1json/schema',
  schema: {
    type: 'object',
    required: ['id'],
    properties: {
      id: { type: 'string', maxLength: 2 },
      kind: { enum: [{ brand: 'visa' }] },
      owner: { $ref: '#/components/schemas/Owner' },
    },
    components: { schemas: { Owner: { type: 'string', nullable: true } } },
  },
  openapiVersion: '3.0',
};

const directory = mkdtempSync(join(tmpdir(), 'stainlex-validator-builder-'));

afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

/** Narrows an imported module to one that exports the validator factory. */
function isFactoryModule(
  value: unknown,
): value is Pick<IMonitorDataModule, 'createPrecompiledValidators'> {
  return typeof value === 'object' && value !== null && 'createPrecompiledValidators' in value;
}

/**
 * Writes the factory to a module, imports it and builds the validators with {@link helpers}.
 *
 * @param factorySource - what the builder emitted.
 * @param name - the module's file name.
 */
async function loadValidators(
  factorySource: string,
  name: string,
): Promise<IPrecompiledValidators> {
  const path = join(directory, name);
  writeFileSync(path, factorySource);
  const imported: unknown = await import(pathToFileURL(path).href);
  if (!isFactoryModule(imported)) {
    throw new Error('the module does not export createPrecompiledValidators');
  }
  return imported.createPrecompiledValidators(helpers);
}

describe('PrecompiledValidatorBuilderService', () => {
  const builder = new PrecompiledValidatorBuilderService();

  it('emits validators that run with the Ajv helpers passed in', async () => {
    const build = builder.build([cardSchema]);
    const validators = await loadValidators(build.factorySource, 'cards.mjs');

    expect(build.validatorCount).toBe(5);
    expect(validators.checkFile({ name: 'a', steps: [{ pause: '1s' }] })).toBe(true);
    expect(validators.checkFile({ name: 'a' })).toBe(false);
    expect(validators.checkFile.errors?.[0]?.message).toContain('steps');
    expect(validators.environmentsFile({ environments: {} })).toBe(true);
    expect(validators.settingsFile({ quorum: { minFailingLocations: 2 } })).toBe(true);
    expect(validators.settingsFile({ quorum: { minFailingLocations: 20 } })).toBe(false);
    expect(validators.state({})).toBe(false);
    const card = validators.responses[cardSchema.pointer];
    expect(card?.({ id: 'ab', kind: { brand: 'visa' }, owner: null })).toBe(true);
    expect(card?.({ id: 'abc' })).toBe(false);
    expect(card?.({ id: 'a', kind: { brand: 'amex' } })).toBe(false);
    expect(Object.isFrozen(validators.responses)).toBe(true);
  });

  it('holds no require, eval or new Function', () => {
    const { factorySource } = builder.build([cardSchema]);

    expect(factorySource).not.toMatch(/\brequire\s*\(|\beval\s*\(|\bnew\s+Function\b/);
    expect(factorySource).toContain('helpers.ucs2length');
    expect(factorySource).toContain('helpers.equal');
  });

  it('leaves out a response schema Ajv cannot compile', async () => {
    const broken: IResolvedResponseSchema = {
      pointer: '/paths/~1broken/get/responses/200/content/application~1json/schema',
      schema: { $ref: '#/components/schemas/Missing' },
      openapiVersion: '3.0',
    };

    const build = builder.build([broken, cardSchema]);
    const validators = await loadValidators(build.factorySource, 'broken.mjs');

    expect(build.validatorCount).toBe(5);
    expect(Object.keys(validators.responses)).toEqual([cardSchema.pointer]);
  });

  it('compiles an OpenAPI 3.1 schema with the 2020-12 dialect', async () => {
    const tuple: IResolvedResponseSchema = {
      pointer: '/paths/~1pairs/get/responses/200/content/application~1json/schema',
      schema: { type: 'array', prefixItems: [{ type: 'string' }, { type: 'integer' }] },
      openapiVersion: '3.1',
    };

    const validators = await loadValidators(builder.build([tuple]).factorySource, 'tuple.mjs');

    expect(validators.responses[tuple.pointer]?.(['a', 1])).toBe(true);
    expect(validators.responses[tuple.pointer]?.([1, 'a'])).toBe(false);
  });

  it('emits the same text for the same schemas in any order', () => {
    const other: IResolvedResponseSchema = { ...cardSchema, pointer: '/paths/~1a/get' };

    expect(builder.build([cardSchema, other]).factorySource).toBe(
      builder.build([other, cardSchema]).factorySource,
    );
  });
});
