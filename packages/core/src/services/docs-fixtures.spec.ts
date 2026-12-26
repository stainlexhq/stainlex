import { fileURLToPath } from 'node:url';

import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import { buildAcmeTargetInputs, createAcmeBuildRequest } from './acme-model.spec-support.js';

/** The docs fixtures: a config and a workspace file each, over a spec of `test/fixtures/openapi/`. */
const fixtureNames = ['petstore-v3', 'spotify', 'honcho'];

/** Resolves a docs fixture's directory. */
function resolveFixture(name: string): string {
  return fileURLToPath(new URL(`../../../../test/fixtures/docs/${name}/`, import.meta.url));
}

describe('the docs fixtures (M20 task 1562)', () => {
  it.each(fixtureNames)('loads each docs fixture with no Error: %s', async (name) => {
    const core = createStainlexCore({
      clock: { now: () => new Date(0) },
      random: { nextFloat: () => 0.5 },
    });

    const outcome = await core.lint(createAcmeBuildRequest(resolveFixture(name)));

    expect(outcome.error).toBeNull();
    expect(
      outcome.diagnostics
        .filter(({ severity }) => severity === DiagnosticSeverity.error)
        .map(({ code, message }) => `${code}: ${message}`),
    ).toEqual([]);
  });

  it('gives one petstore operation a hand-written example, and changes nothing else in it', async () => {
    const { model } = await buildAcmeTargetInputs(resolveFixture('petstore-v3'));
    const pets = model.resources.find(({ name }) => name === 'pets');

    expect(pets?.methods.filter(({ examples }) => examples.length > 0)).toMatchObject([
      {
        name: 'retrieve',
        parameters: [{ wireName: 'petId' }],
        examples: [{ title: 'Fetch the pet named doggie' }],
      },
    ]);
  });
});
