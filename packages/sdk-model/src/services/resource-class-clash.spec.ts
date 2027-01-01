import type { IDiagnostic } from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import type { ISdkModel } from '../interfaces/i-sdk-model.js';
import { buildInlineSdkModel } from './sdk-model-build.spec-support.js';

/** A spec with one `Card` schema, one `Address` schema that `Card` shares, and three read routes. */
const specYaml = `openapi: 3.0.3
info: { title: Cards API, version: 1.0.0 }
paths:
  /accounts/{id}:
    get:
      parameters:
        - { name: id, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: The account.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Account' }
  /cards/{id}:
    get:
      parameters:
        - { name: id, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: The card.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Card' }
  /policies/{id}:
    get:
      parameters:
        - { name: id, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: The policy.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Policy' }
components:
  schemas:
    Account: { type: object, properties: { id: { type: string } } }
    Policy: { type: object, properties: { id: { type: string } } }
    Card:
      type: object
      properties:
        id: { type: string }
        address: { $ref: '#/components/schemas/Address' }
    Address: { type: object, properties: { line1: { type: string } } }
`;

/**
 * Builds a config whose resources are the given YAML under `resources:`.
 *
 * @param resources - the resources, indented two spaces.
 * @param edition - the config's edition line, or nothing for the default.
 * @returns the whole config.
 */
function buildConfig(resources: string, edition = ''): string {
  return `organization: { name: acme }
environments: { production: https://x.example }
readme: {}
${edition}resources:
${resources}`;
}

/**
 * Lists the names of every model of an SDK model, in order.
 *
 * @param model - the SDK model.
 * @returns the names.
 */
function listModelNames(model: ISdkModel): string[] {
  return model.models.map(({ name }) => name);
}

/**
 * Lists the `Name/Collision` findings.
 *
 * @param diagnostics - every finding.
 * @returns each one's message.
 */
function listCollisions(diagnostics: readonly IDiagnostic[]): string[] {
  return diagnostics.filter(({ code }) => code === 'Name/Collision').map(({ message }) => message);
}

describe('resource class names in the type-name scope (F7, M5c task 494)', () => {
  it('hypeman-ts-22f83f9d SnapshotSchedule2: keeps the name of a model named like a sub-resource class of its own resource, as H and hypeman-go do', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      specYaml,
      buildConfig(`  accounts:
    models: { cards: Account }
    methods:
      retrieve: get /accounts/{id}
    subresources:
      cards:
        methods:
          retrieve: get /cards/{id}
`),
    );

    expect(listModelNames(model)).toEqual(['Cards']);
    expect(model.resources[0]?.subresources.map(({ name }) => name)).toEqual(['cards']);
    expect(model.models[0]?.nameBeforeClassRename).toBeNull();
    expect(listCollisions(diagnostics)).toEqual([]);
  });

  it('still renames it when another resource has the class name of its resource, since a file could not tell their modules apart', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      specYaml,
      buildConfig(`  accounts:
    models: { cards: Account }
    methods:
      retrieve: get /accounts/{id}
    subresources:
      cards:
        methods:
          retrieve: get /cards/{id}
  policies:
    methods:
      retrieve: get /policies/{id}
    subresources:
      accounts:
        methods:
          retrieve: get /accounts/{id}
`),
    );

    expect(listModelNames(model)).toEqual(['Cards2']);
    expect(model.models.map(({ nameBeforeClassRename }) => nameBeforeClassRename)).toEqual([
      'Cards',
    ]);
    expect(listCollisions(diagnostics)).toEqual([
      'The model accounts.cards would be named Cards, which is also the class name of a resource under accounts, so it is named Cards2.',
    ]);
  });

  it('hypeman-ts-22f83f9d Resources2: keeps the name of a model named like its own resource class, as H and hypeman-go do', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      specYaml,
      buildConfig(`  accounts:
    models: { accounts: Account }
    methods:
      retrieve: get /accounts/{id}
`),
    );

    expect(listModelNames(model)).toEqual(['Accounts']);
    expect(model.models[0]?.nameBeforeClassRename).toBeNull();
    expect(listCollisions(diagnostics)).toEqual([]);
  });

  it('task 639 TS round 4b fix 1: still renames a nested model named like its own sub-resource class, which no pin shows merged', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      specYaml,
      buildConfig(`  accounts:
    methods:
      retrieve: get /accounts/{id}
    subresources:
      cards:
        models: { cards: Card }
        methods:
          retrieve: get /cards/{id}
`),
    );

    expect(listModelNames(model)).toEqual(['Cards2']);
    expect(listCollisions(diagnostics)).toHaveLength(1);
  });

  it('renames a model named like a top-level resource class from another resource, past a taken fallback', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      specYaml,
      buildConfig(`  accounts:
    models: { cards: Account, cards2: Policy }
    methods:
      retrieve: get /accounts/{id}
  cards:
    methods:
      retrieve: get /cards/{id}
`),
    );

    expect(listModelNames(model)).toEqual(['Cards3', 'Cards2']);
    expect(listCollisions(diagnostics)).toEqual([
      'The model accounts.cards would be named Cards, which is also the class name of a resource at the top level, so it is named Cards3.',
    ]);
  });

  it('does not flag two sub-resources of one name under different parents against each other, nor a model beside neither', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      specYaml,
      buildConfig(`  accounts:
    methods:
      retrieve: get /accounts/{id}
    subresources:
      policies:
        methods:
          retrieve: get /policies/{id}
  cards:
    models: { policies: Card }
    methods:
      retrieve: get /cards/{id}
    subresources:
      policies:
        models: { address: Address }
`),
    );

    expect(listModelNames(model)).toEqual(['Policies', 'Address']);
    expect(listCollisions(diagnostics)).toEqual([]);
  });

  it('numbers a normalizer V2 shared type named like a resource class', async () => {
    const { model, diagnostics } = await buildInlineSdkModel(
      specYaml,
      buildConfig(
        `  cards:
    methods:
      retrieve: get /cards/{id}
  address:
    methods:
      retrieve: get /accounts/{id}
`,
        'edition: 2026-05-06\n',
      ),
    );

    expect(listModelNames(model)).toEqual(['Address2']);
    expect(listCollisions(diagnostics)).toEqual([expect.stringContaining('Address2')]);
  });
});
