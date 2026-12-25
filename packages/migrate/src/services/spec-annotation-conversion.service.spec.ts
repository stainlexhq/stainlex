import {
  createConfigModule,
  type IJsonObject,
  type JsonValue,
  KeyPathService,
} from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { type IPointerPositionIndex, SpecPointerService } from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { annotationConfigTargets } from '../constants/annotation-config-targets.constant.js';
import { AnnotationPlacement } from '../enums/annotation-placement.enum.js';
import { AnnotationConfigKeyUndocumentedException } from '../exceptions/annotation-config-key-undocumented.exception.js';
import type { IAnnotationRule } from '../interfaces/i-annotation-rule.js';
import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import { AnnotatedNodeWalkService } from './annotated-node-walk.service.js';
import { AnnotationFragmentMergeService } from './annotation-fragment-merge.service.js';
import { AnnotationRuleKeyService } from './annotation-rule-key.service.js';
import { SpecAnnotationConversionService } from './spec-annotation-conversion.service.js';

const keyPathService = new KeyPathService();
const { keyOwnershipRegistryService } = createConfigModule(
  createSourcePositionsModule().yamlSourceService,
);
const specPointerService = new SpecPointerService();
const noPositions: IPointerPositionIndex = { positionOf: () => null, configOriginOf: () => null };

/** Builds the engine over a target list. */
function createEngine(
  configTargets: readonly string[] = annotationConfigTargets,
): SpecAnnotationConversionService {
  return new SpecAnnotationConversionService({
    annotatedNodeWalkService: new AnnotatedNodeWalkService(specPointerService),
    annotationFragmentMergeService: new AnnotationFragmentMergeService(specPointerService),
    keyOwnershipRegistryService,
    annotationRuleKeyService: new AnnotationRuleKeyService(keyPathService, configTargets),
    keyPathService,
    configTargets,
  });
}

/** A rule row that declares the keys given and whose converter is the given function. */
function rule(
  extensionName: string,
  placement: AnnotationPlacement,
  configKeys: readonly string[],
  convert: (value: JsonValue, pointer: string) => readonly IConfigFragment[],
): IAnnotationRule {
  return { extensionName, placement, configKeys, convert };
}

/** A fake source's rule table: group and method names, a cursor scheme, and document retries. */
const fakeRules: readonly IAnnotationRule[] = [
  rule('x-fake-group', AnnotationPlacement.operation, ['$resource'], (value) => [
    { keyPath: ['$resource'], value },
  ]),
  rule('x-fake-name', AnnotationPlacement.operation, ['$method_name'], (value) => [
    { keyPath: ['$method_name'], value },
  ]),
  rule(
    'x-fake-pagination',
    AnnotationPlacement.operation,
    ['pagination', '$method.paginated'],
    (value, pointer) => {
      const name = `page${String(pointer.length)}`;
      return [
        {
          keyPath: ['pagination'],
          value: {
            name,
            type: 'cursor',
            request: { cursor: { type: 'string' } },
            response: { next: value },
          },
        },
        { keyPath: ['$method', 'paginated'], value: name },
      ];
    },
  ),
  rule(
    'x-fake-retries',
    AnnotationPlacement.document,
    ['client_settings.default_retries'],
    (value) => [{ keyPath: ['client_settings', 'default_retries'], value: { max_retries: value } }],
  ),
];

/** A get answering 200, with the given extensions. */
function operation(extensions: IJsonObject): IJsonObject {
  return { ...extensions, responses: { '200': { description: 'ok' } } };
}

const document: IJsonObject = {
  openapi: '3.1.0',
  info: { title: 'Acme', version: '1' },
  'x-fake-retries': 3,
  paths: {
    '/pets': {
      get: operation({
        'x-fake-group': 'pets',
        'x-fake-name': 'list',
        'x-fake-pagination': { type: 'string' },
      }),
      post: operation({ 'x-fake-group': 'pets', 'x-fake-name': 'create' }),
    },
    '/owners': {
      get: operation({ 'x-fake-name': 'list_owners', 'x-fake-pagination': { type: 'string' } }),
    },
    '/pets/{id}/toys': {
      get: operation({ 'x-fake-group': ['pets', 'toys'], 'x-fake-name': 'list' }),
    },
  },
};

/** Converts a spec with the fake table, or another one. */
function convert(
  spec: IJsonObject,
  rules: readonly IAnnotationRule[] = fakeRules,
): { fragments: readonly IConfigFragment[]; collector: DiagnosticCollector } {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const fragments = createEngine().convert(
    { document: spec, positions: noPositions, rules },
    collector,
  );
  return { fragments, collector };
}

describe('SpecAnnotationConversionService', () => {
  it('a fake rule table builds a resource tree from group and method names', () => {
    const { fragments, collector } = convert(document);

    expect(collector.list()).toEqual([]);
    expect(fragments.map(({ keyPath }) => keyPath.join('.'))).toEqual([
      'client_settings.default_retries',
      'resources.pets.methods.list',
      'pagination',
      'resources.pets.methods.create',
      'resources.$client.methods.list_owners',
      'resources.pets.subresources.toys.methods.list',
    ]);
    expect(fragments[3]?.value).toBe('post /pets');
    expect(fragments[5]?.value).toBe('get /pets/{id}/toys');
  });

  it('pagination schemes are deduplicated by shape, and a method is pointed at the kept name', () => {
    const { fragments } = convert(document);
    const pagination = fragments.find(({ keyPath }) => keyPath[0] === 'pagination');
    const listOwners = fragments.find(({ keyPath }) => keyPath.at(-1) === 'list_owners');
    const listPets = fragments.find(
      ({ keyPath }) => keyPath.join('.') === 'resources.pets.methods.list',
    );

    expect(Array.isArray(pagination?.value) ? pagination.value : []).toHaveLength(1);
    expect(listPets?.value).toEqual({ endpoint: 'get /pets', paginated: 'page17' });
    expect(listOwners?.value).toEqual({ endpoint: 'get /owners', paginated: 'page17' });
  });

  it('keeps the first of two conflicting fragments and reports the second as Import/PartialMapping', () => {
    const { fragments, collector } = convert({
      paths: {
        '/a': { get: operation({ 'x-fake-group': 'pets', 'x-fake-name': 'list' }) },
        '/b': { get: operation({ 'x-fake-group': 'pets', 'x-fake-name': 'list' }) },
      },
    });

    expect(fragments).toEqual([
      { keyPath: ['resources', 'pets', 'methods', 'list'], value: 'get /a' },
    ]);
    expect(collector.list().map(({ code }) => code)).toEqual(['Import/PartialMapping']);
    expect(collector.list()[0]?.message).toContain('/paths/~1a/get');
  });

  it('joins two rules that set one object method setting instead of overwriting', () => {
    const mcpRule = (name: string, key: string): IAnnotationRule =>
      rule(name, AnnotationPlacement.operation, ['$method.mcp'], (value) => [
        { keyPath: ['$method', 'mcp'], value: { [key]: value } },
      ]);
    const { fragments } = convert(
      {
        paths: {
          '/a': {
            get: operation({
              'x-fake-name': 'read',
              'x-fake-mcp-name': 'tool',
              'x-fake-mcp-description': 'Reads.',
            }),
          },
        },
      },
      [
        ...fakeRules,
        mcpRule('x-fake-mcp-name', 'tool_name'),
        mcpRule('x-fake-mcp-description', 'description'),
      ],
    );

    expect(fragments).toEqual([
      {
        keyPath: ['resources', '$client', 'methods', 'read'],
        value: { endpoint: 'get /a', mcp: { tool_name: 'tool', description: 'Reads.' } },
      },
    ]);
  });

  it('reports an operation with a group but no method name, and places nothing for it', () => {
    const { fragments, collector } = convert({
      paths: { '/a': { get: operation({ 'x-fake-group': 'pets' }) } },
    });

    expect(fragments).toEqual([]);
    expect(collector.list()[0]?.code).toBe('Import/PartialMapping');
    expect(collector.list()[0]?.message).toContain('get /a');
  });

  it('joins skipped operations with no method name into one unspecified_endpoints list', () => {
    const ignore = rule(
      'x-fake-ignore',
      AnnotationPlacement.operation,
      ['$method.skip'],
      (value) => [{ keyPath: ['$method', 'skip'], value }],
    );
    const { fragments, collector } = convert(
      {
        paths: {
          '/a': { get: operation({ 'x-fake-ignore': true, 'x-fake-group': 'pets' }) },
          '/b': {
            get: operation({ 'x-fake-ignore': true }),
            post: operation({ 'x-fake-ignore': true, 'x-fake-name': 'create' }),
          },
        },
      },
      [...fakeRules, ignore],
    );

    expect(collector.list()).toEqual([]);
    expect(fragments).toEqual([
      { keyPath: ['unspecified_endpoints'], value: ['get /a', 'get /b'] },
      {
        keyPath: ['resources', '$client', 'methods', 'create'],
        value: { endpoint: 'post /b', skip: true },
      },
    ]);
  });

  it('does not point a method at a scheme whose name a dropped duplicate took (reported instead)', () => {
    const scheme = (name: string, next: string): IAnnotationRule =>
      rule(`x-fake-scheme-${name}-${next}`, AnnotationPlacement.operation, ['pagination'], () => [
        { keyPath: ['pagination'], value: { name, type: 'cursor', response: { next } } },
      ]);
    const rules = [scheme('x', 'a'), scheme('y', 'a'), scheme('y', 'b')];
    const { fragments, collector } = convert(
      {
        paths: {
          '/a': { get: operation({ 'x-fake-scheme-x-a': true }) },
          '/b': { get: operation({ 'x-fake-scheme-y-a': true }) },
          '/c': { get: operation({ 'x-fake-scheme-y-b': true }) },
        },
      },
      rules,
    );

    expect(fragments).toEqual([
      { keyPath: ['pagination'], value: [{ name: 'x', type: 'cursor', response: { next: 'a' } }] },
    ]);
    expect(collector.list().map(({ code }) => code)).toEqual(['Import/PartialMapping']);
    expect(collector.list()[0]?.message).toContain('now pages with the first scheme');
  });

  it('a rule writing an undocumented key fails at construction', () => {
    let isConverted = false;
    const inventing = rule(
      'x-fake-invented',
      AnnotationPlacement.document,
      ['client_settings.invented_knob'],
      () => {
        isConverted = true;
        return [{ keyPath: ['client_settings', 'invented_knob'], value: true }];
      },
    );

    expect(() => convert({ paths: {} }, [...fakeRules, inventing])).toThrow(
      AnnotationConfigKeyUndocumentedException,
    );
    expect(() => convert({ paths: {} }, [inventing])).toThrow('client_settings.invented_knob');
    expect(isConverted).toBe(false);
  });

  it('a method setting declared on an undocumented key fails before the walk', () => {
    const inventing = rule(
      'x-fake-invented',
      AnnotationPlacement.operation,
      ['$method_name', '$method.invented_knob'],
      () => [],
    );

    expect(() => convert({}, [inventing])).toThrow('$method.invented_knob');
  });

  it('a fragment outside the declared keys of its rule fails when the rule returns it', () => {
    const straying = rule(
      'x-fake-straying',
      AnnotationPlacement.document,
      ['client_settings.default_headers'],
      () => [{ keyPath: ['client_settings', 'default_retries'], value: { max_retries: 1 } }],
    );
    const strayingSetting = rule(
      'x-fake-straying',
      AnnotationPlacement.operation,
      ['$method_name', '$method.skip'],
      () => [
        { keyPath: ['$method_name'], value: 'list' },
        { keyPath: ['$method', 'paginated'], value: true },
      ],
    );

    expect(() => convert({ 'x-fake-straying': true }, [straying])).toThrow(
      'client_settings.default_retries',
    );
    expect(() =>
      convert({ paths: { '/a': { get: operation({ 'x-fake-straying': true }) } } }, [
        strayingSetting,
      ]),
    ).toThrow('outside its declared configKeys');
  });

  it('an undocumented target fails at construction', () => {
    expect(() =>
      createEngine([...annotationConfigTargets, 'client_settings.invented_knob']),
    ).toThrow(AnnotationConfigKeyUndocumentedException);
    expect(() => createEngine()).not.toThrow();
  });

  it('gives the same fragments on every run', () => {
    expect(convert(document).fragments).toEqual(convert(document).fragments);
  });
});
