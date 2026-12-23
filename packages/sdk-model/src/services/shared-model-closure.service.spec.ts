import { ConfigFixPatchService, KeyPathService } from '@stainlex/config';
import type { IDiagnostic } from '@stainlex/diagnostics';
import { YamlEditService } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { buildInlineSdkModel } from './sdk-model-build.spec-support.js';

const code = 'Model/SharedUsesUnshared';

/** A spec whose `Pet` uses `Category`, which uses `Label`, and `Tag`. */
const specYaml = `openapi: 3.0.3
info: { title: Pets API, version: 1.0.0 }
paths:
  /pets:
    get:
      responses:
        '200':
          description: A pet.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Pet' }
components:
  schemas:
    Pet:
      type: object
      properties:
        name: { type: string }
        category: { $ref: '#/components/schemas/Category' }
        tags: { type: array, items: { $ref: '#/components/schemas/Tag' } }
    Category:
      type: object
      properties:
        label: { $ref: '#/components/schemas/Label' }
    Label: { type: object, properties: { text: { type: string } } }
    Tag: { type: object, properties: { name: { type: string } } }
`;

const configYaml = `organization: { name: pets }
resources:
  $shared:
    models:
      pet: Pet
  catalogue:
    models:
      category: Category
      label: Label
    subresources:
      tags:
        models:
          tag: Tag
    methods:
      list: get /pets
targets:
  typescript: { package_name: pets }
`;

function findShared(diagnostics: readonly IDiagnostic[]): IDiagnostic[] {
  return diagnostics.filter((diagnostic) => diagnostic.code === code);
}

describe('SharedModelClosureService', () => {
  it('raises an Error for a $shared model using models of a resource, with a patch moving them and what they use', async () => {
    const { diagnostics } = await buildInlineSdkModel(specYaml, configYaml);

    const [finding] = findShared(diagnostics);

    expect(findShared(diagnostics)).toHaveLength(1);
    expect(finding?.severity).toBe('error');
    expect(finding?.message).toContain("'Pet' uses Category, Tag");
    expect(finding?.location.config?.keyPath).toBe('resources.$shared.models.pet');
    expect(
      finding?.patch?.operations.map(({ kind, keyPath, value }) => [kind, keyPath, value]),
    ).toEqual([
      ['move', 'resources.catalogue.models.category', 'resources.$shared.models.category'],
      ['move', 'resources.catalogue.subresources.tags.models.tag', 'resources.$shared.models.tag'],
      ['move', 'resources.catalogue.models.label', 'resources.$shared.models.label'],
    ]);
  });

  it('is cleared by applying the patch, which keeps every other line', async () => {
    const { diagnostics } = await buildInlineSdkModel(specYaml, configYaml);
    const patch = findShared(diagnostics)[0]?.patch ?? { operations: [] };
    const patched = new ConfigFixPatchService(
      new KeyPathService(),
      new YamlEditService(),
    ).applyFixPatch(configYaml, patch);

    const again = await buildInlineSdkModel(specYaml, patched);

    expect(findShared(again.diagnostics)).toEqual([]);
    expect(
      again.model.models
        .filter(({ resourcePath }) => resourcePath[0] === '$shared')
        .map(({ name }) => name),
    ).toEqual(['Pet', 'Category', 'Tag', 'Label']);
    expect(patched).toContain('list: get /pets');
  });

  it('raises nothing when $shared uses only shared models', async () => {
    const closed = `organization: { name: pets }
resources:
  $shared:
    models:
      pet: Pet
      category: Category
      label: Label
      tag: Tag
  catalogue:
    methods:
      list: get /pets
targets:
  typescript: { package_name: pets }
`;

    const { diagnostics } = await buildInlineSdkModel(specYaml, closed);

    expect(findShared(diagnostics)).toEqual([]);
  });
});
