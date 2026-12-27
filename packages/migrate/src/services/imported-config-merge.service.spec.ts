import { createBootstrapModule, type IInitEmitInput } from '@stainlex/bootstrap';
import { createConfigModule, KeyPathService } from '@stainlex/config';
import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
} from '@stainlex/diagnostics';
import { type IOpenApiDocument, SpecPointerService } from '@stainlex/openapi';
import { ModelNamingService } from '@stainlex/sdk-model';
import { createSourcePositionsModule, YamlEditService } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import { ImportedConfigMergeService } from './imported-config-merge.service.js';

const configModule = createConfigModule(createSourcePositionsModule().yamlSourceService);
const bootstrap = createBootstrapModule(
  new SpecPointerService(),
  configModule.editionService,
  new YamlEditService(),
  new ModelNamingService(),
);
const service = new ImportedConfigMergeService(
  bootstrap.initYamlEmitterService,
  new YamlEditService(),
  createSourcePositionsModule().yamlSourceService,
  new KeyPathService(),
);

/** A `GET` answering 200 with an object. */
const okResponse = {
  responses: {
    '200': {
      content: { 'application/json': { schema: { type: 'object', properties: {} } } },
    },
  },
};

/** Two resources: `pets` (list and create) and `owners` (retrieve). */
const document: IOpenApiDocument = {
  openapi: '3.1.0',
  info: { title: 'Acme Inc' },
  paths: {
    '/pets': { get: okResponse, post: okResponse },
    '/owners/{id}': {
      get: {
        ...okResponse,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      },
    },
  },
};

/** The bootstrap's guesses for the document, as `init` makes them. */
function guessFor(spec: IOpenApiDocument): IInitEmitInput {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const resourceGuess = bootstrap.resourceGuessService.guess(spec);
  const methods = bootstrap.methodGuessService.nameMethods(resourceGuess, collector);
  return {
    organizationName: 'Acme Inc',
    methods,
    models: bootstrap.modelGuessService.guessModels(spec, methods),
    pagination: bootstrap.paginationGuessService.guessPagination(spec, methods),
    auth: bootstrap.authGuessService.guess(spec, {
      org: 'Acme Inc',
      collector,
      positions: { positionOf: () => null, configOriginOf: () => null },
      targets: ['typescript'],
      isClientOptionNameFree: () => true,
    }),
    unspecifiedOperations: resourceGuess.unspecifiedOperations,
    assistProviders: [],
  };
}

/** Merges the fragments over the document's guess. */
function mergeWith(mappedFragments: readonly IConfigFragment[]): {
  text: string;
  collector: DiagnosticCollector;
} {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const text = service.merge(
    { guess: guessFor(document), mappedFragments, specPath: '/repo/openapi.yml' },
    collector,
  );
  return { text, collector };
}

const mapped: readonly IConfigFragment[] = [
  { keyPath: ['organization', 'name'], value: 'Mapped Org' },
  {
    keyPath: ['targets'],
    value: { typescript: { package_name: 'mapped-sdk', edition: 'typescript.2025-10-10' } },
  },
  { keyPath: ['resources', 'animals', 'methods', 'list_all'], value: 'get /pets' },
  { keyPath: ['openapi', 'code_samples'], value: 'readme' },
];

describe('ImportedConfigMergeService', () => {
  it('a mapped key wins over the guess, as a whole', () => {
    const { text } = mergeWith(mapped);

    expect(text).toContain('organization:\n  name: Mapped Org\n');
    expect(text).toContain('targets:\n  typescript:\n    package_name: mapped-sdk\n');
    expect(text).not.toContain('package_name: acme-inc');
    expect(text).toContain('openapi:\n  code_samples: readme\n');
  });

  it('leaves out a guessed method whose endpoint the source binds, and keeps the rest of the guess', () => {
    const { text } = mergeWith(mapped);

    expect(text.match(/get \/pets/g)).toHaveLength(1);
    expect(text).toContain('animals:\n    methods:\n      list_all: get /pets\n');
    expect(text).toContain('post /pets');
    expect(text).toContain('get /owners/{id}');
  });

  it('lists the guessed keys once, in one Import/Guessed Note, and no mapped key', () => {
    const { collector } = mergeWith(mapped);
    const notes = collector.list().filter(({ code }) => code === 'Import/Guessed');

    expect(notes).toHaveLength(1);
    expect(notes[0]?.severity).toBe(DiagnosticSeverity.note);
    expect(notes[0]?.message).toContain('edition');
    expect(notes[0]?.message).toContain('resources.owners');
    expect(notes[0]?.message).not.toContain('organization');
    expect(notes[0]?.message).not.toContain('targets');
    expect(notes[0]?.location.spec?.file).toBe('/repo/openapi.yml');
  });

  it('lists a guessed resource that only lost a bound method, whole, with its rule comment', () => {
    const { text, collector } = mergeWith(mapped);
    const note = collector.list().find(({ code }) => code === 'Import/Guessed');

    expect(note?.message).toContain('resources.pets');
    expect(text).toMatch(/# init: [^\n]*\n {2}pets:/);
  });

  it('lists the untouched guessed keys inside a block a mapped key sits in', () => {
    const { collector } = mergeWith([
      { keyPath: ['resources', 'pets', 'methods', 'list_all'], value: 'get /pets' },
    ]);
    const note = collector.list().find(({ code }) => code === 'Import/Guessed');

    expect(note?.message).toContain('resources.pets.methods.create');
    expect(note?.message).not.toMatch(/resources\.pets(,|\.)? /);
    expect(note?.message).not.toContain('resources.pets.methods.list,');
  });

  it('counts an endpoint the source marks unspecified as bound, so the guess does not bind it', () => {
    const { text } = mergeWith([{ keyPath: ['unspecified_endpoints'], value: ['post /pets'] }]);

    expect(text).toContain('unspecified_endpoints:\n  - post /pets\n');
    expect(text.match(/post \/pets/g)).toHaveLength(1);
  });

  it('keeps the first of two mapped values at related keys, and reports the second', () => {
    const { text, collector } = mergeWith([
      { keyPath: ['organization'], value: { name: 'First' } },
      { keyPath: ['organization', 'name'], value: 'Second' },
      { keyPath: ['organization'], value: { name: 'First' } },
    ]);
    const conflicts = collector.list().filter(({ code }) => code === 'Import/PartialMapping');

    expect(text).toContain('name: First');
    expect(text).not.toContain('Second');
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.message).toContain('organization.name');
  });

  it('names a guessed endpoint a mapped key replaces without binding it', () => {
    const { collector } = mergeWith([
      { keyPath: ['resources', 'pets', 'methods', 'create'], value: 'post /owners' },
    ]);
    const note = collector.list().find(({ code }) => code === 'Import/Guessed');

    expect(note?.message).toContain('leave these endpoints unbound: post /pets');
  });

  it('drops the rule comment of every block the source set or the guess lost', () => {
    const { text } = mergeWith(mapped);
    const organizationIndex = text.indexOf('organization:');

    expect(text.slice(Math.max(0, organizationIndex - 30), organizationIndex)).not.toContain(
      '# init:',
    );
    expect(text).toContain('# init:');
  });

  it('gives the same bytes on every run, LF only', () => {
    const first = mergeWith(mapped).text;

    expect(mergeWith(mapped).text).toBe(first);
    expect(first).not.toContain('\r');
  });

  it('the result loads and validates', () => {
    const { text } = mergeWith(mapped);
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const loaded = configModule.configLoaderService.loadBytes(
      '/repo/stainlex.yml',
      new TextEncoder().encode(text),
      collector,
    );
    const config = configModule.configValidationService.validate(loaded, collector);
    const failures = collector
      .list()
      .filter(
        ({ severity }) =>
          severity === DiagnosticSeverity.error || severity === DiagnosticSeverity.fatal,
      );

    expect(failures).toEqual([]);
    expect(config?.organization.name).toBe('Mapped Org');
  });
});
