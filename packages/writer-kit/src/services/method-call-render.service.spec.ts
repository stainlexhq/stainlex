import { fileURLToPath } from 'node:url';

import type { ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { ClientConstructionRenderService } from './client-construction-render.service.js';
import { createStubLanguageProfile } from './language-profile.spec-support.js';
import { MethodCallRenderService } from './method-call-render.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/readme/', import.meta.url),
);
const languageProfile = createStubLanguageProfile('stub');
const methodCallRenderService = new MethodCallRenderService(languageProfile);
let model: ISdkModel;

beforeAll(async () => {
  model = await buildFixtureModel(fixtureDirectory, ['typescript']);
});

describe('MethodCallRenderService', () => {
  it('renders positional parameters first, then the params object, keyed by the SDK names', () => {
    const call = methodCallRenderService.build(
      model,
      { resourcePath: ['cards'], methodName: 'replace' },
      { card_id: 'c1', card: { id: 'c1', label: 'Gold' } },
    );

    expect(call.callee).toBe('client.cards.replace');
    expect(call.args).toEqual(['c1', '{ id: c1, label: Gold }']);
    expect(call.method.name).toBe('replace');
  });

  it('lets a supplied source value win over the JSON value', () => {
    const call = methodCallRenderService.build(
      model,
      { resourcePath: ['messages'], methodName: 'create' },
      { model: 'claude' },
      { stream: 'true' },
    );

    expect(call.args.join(', ')).toContain('true');
    expect(call.args.join(', ')).toContain('claude');
  });

  it('throws on a method the SDK model does not have', () => {
    expect(() =>
      methodCallRenderService.build(model, { resourcePath: ['cards'], methodName: 'nope' }, {}),
    ).toThrow('cards.nope is not a method of the SDK model');
  });

  it('writes nested JSON values through the profile', () => {
    expect(methodCallRenderService.toLiteral({ tags: ['a', null] })).toBe('{ tags: [a, null] }');
  });
});

describe('ClientConstructionRenderService', () => {
  it('constructs the client with its required options', () => {
    expect(new ClientConstructionRenderService(languageProfile).build(model, [])).toBe(
      'client = Acme',
    );
  });
});
