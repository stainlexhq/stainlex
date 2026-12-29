import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { IJsonObject } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import {
  createOpenapiModule,
  NodeRemoteDocumentFetcher,
  SpecPointerService,
} from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { loadAcmeFixture } from './acme-fixture.spec-support.js';
import { MockSpecFileService } from './mock-spec-file.service.js';

const acmeFixture = await loadAcmeFixture();

describe('MockSpecFileService', () => {
  const { directory, spec } = acmeFixture;
  const { yamlSourceService } = createSourcePositionsModule();
  const service = new MockSpecFileService(new SpecPointerService());

  it('writes the spec to scripts/mock-spec.json', () => {
    expect(service.build(spec).path).toBe('scripts/mock-spec.json');
  });

  it('writes the spec file as JSON with the same content, in two-space indent and LF', () => {
    const { content } = service.build(spec);
    const yamlText = readFileSync(join(directory, 'openapi.yml'));

    expect(JSON.parse(content)).toEqual(yamlSourceService.parse('openapi.yml', yamlText).data);
    expect(content.startsWith('{\n  "openapi": "3.0.3",\n')).toBe(true);
    expect(content.endsWith('}\n')).toBe(true);
    expect(content).not.toContain('\r');
  });

  it('keeps what the SDK model drops, so the mock sees the spec as written', () => {
    const { content } = service.build(spec);

    expect(content).toContain('"nullable": true');
    expect(content).toContain('"/internal/health"');
  });

  it('drops the broken references nothing uses, and keeps every other one', () => {
    const reference = (name: string): IJsonObject => ({ $ref: `#/components/schemas/${name}` });
    const broken = {
      ...spec,
      bundledDocument: {
        components: {
          schemas: { A: reference('Unused'), B: reference('Used'), C: reference('A') },
        },
      },
    };

    const { content } = service.build(broken, ['#/components/schemas/Unused']);

    expect(JSON.parse(content)).toEqual({
      components: { schemas: { A: {}, B: reference('Used'), C: reference('A') } },
    });
  });

  it('the mock spec has no x-stainless keys', () => {
    const decorated = {
      ...spec,
      bundledDocument: {
        ...spec.bundledDocument,
        'x-stainless-skip': true,
        'x-enum-descriptions': ['kept'],
        info: { ...spec.document.info, 'x-stainless-model': 'a.b' },
      },
    };

    const { content } = service.build(decorated);

    expect(content).not.toContain('x-stainless-');
    expect(content).toContain('"x-enum-descriptions"');
  });

  it('drops a name readOnly on the property or beside its $ref from required, and keeps one readOnly only through its $ref (T3)', () => {
    const components: IJsonObject = {
      schemas: {
        Rule: {
          type: 'object',
          required: ['id', 'version', 'stamp', 'name', 'missing'],
          properties: {
            id: { allOf: [{ $ref: '#/components/schemas/Id' }, { readOnly: true }] },
            version: { $ref: '#/components/schemas/Version' },
            stamp: { type: 'string', readOnly: true },
            name: { type: 'string' },
          },
        },
        Id: { type: 'string' },
        Version: { type: 'string', readOnly: true },
      },
    };
    const decorated = { ...spec, bundledDocument: { ...spec.bundledDocument, components } };

    const { content } = service.build(decorated);

    expect(JSON.parse(content)).toMatchObject({
      components: { schemas: { Rule: { required: ['version', 'name', 'missing'] } } },
    });
  });

  it('drops readOnly from a component schema, which a $ref target never applies to a request (ruling 6)', () => {
    const components: IJsonObject = {
      schemas: {
        Rule: {
          type: 'object',
          additionalProperties: false,
          properties: { id: { $ref: '#/components/schemas/Id' } },
        },
        Id: { type: 'string', minLength: 32, readOnly: true },
      },
    };
    const decorated = { ...spec, bundledDocument: { ...spec.bundledDocument, components } };

    const { content } = service.build(decorated);

    expect(JSON.parse(content)).toMatchObject({
      components: { schemas: { Id: { type: 'string', minLength: 32 } } },
    });
    expect(JSON.parse(content)).not.toMatchObject({
      components: { schemas: { Id: { readOnly: true } } },
    });
  });

  it('keeps readOnly on the property itself, beside its $ref and in an allOf entry beside it, even when the $ref target is readOnly too (ruling 6)', () => {
    const components: IJsonObject = {
      schemas: {
        Rule: {
          type: 'object',
          properties: {
            own: { type: 'string', readOnly: true },
            sibling: { $ref: '#/components/schemas/Id', readOnly: true },
            composed: { allOf: [{ $ref: '#/components/schemas/Id' }, { readOnly: true }] },
          },
        },
        Id: { type: 'string', readOnly: true },
      },
    };
    const decorated = { ...spec, bundledDocument: { ...spec.bundledDocument, components } };

    const { content } = service.build(decorated);

    expect(JSON.parse(content)).toMatchObject({
      components: {
        schemas: {
          Id: { type: 'string' },
          Rule: {
            properties: {
              own: { readOnly: true },
              sibling: { readOnly: true },
              composed: { allOf: [{ $ref: '#/components/schemas/Id' }, { readOnly: true }] },
            },
          },
        },
      },
    });
  });

  it('drops the requestBody of a GET or HEAD operation, which the SDK never sends, and keeps a POST one (T14)', () => {
    const body: IJsonObject = {
      required: true,
      content: { 'application/json': { schema: { type: 'object' } } },
    };
    const ok: IJsonObject = { '200': { description: 'ok' } };
    const paths: IJsonObject = {
      '/lookup': {
        get: { requestBody: body, responses: ok },
        head: { requestBody: body, responses: ok },
        post: { requestBody: body, responses: ok },
      },
    };
    const decorated = { ...spec, bundledDocument: { ...spec.bundledDocument, paths } };

    const { content } = service.build(decorated);

    expect(JSON.parse(content)).toEqual(
      expect.objectContaining({
        paths: {
          '/lookup': {
            get: { responses: ok },
            head: { responses: ok },
            post: { requestBody: body, responses: ok },
          },
        },
      }),
    );
  });

  it('drops the GET body of a path item a $ref points at, and keeps the $ref (T14, M5)', () => {
    const body: IJsonObject = {
      required: true,
      content: { 'application/json': { schema: { type: 'object' } } },
    };
    const ok: IJsonObject = { '200': { description: 'ok' } };
    const paths: IJsonObject = { '/lookup': { $ref: '#/components/pathItems/Lookup' } };
    const components: IJsonObject = {
      pathItems: { Lookup: { get: { requestBody: body, responses: ok } } },
    };
    const decorated = {
      ...spec,
      bundledDocument: { ...spec.bundledDocument, paths, components },
    };

    const { content } = service.build(decorated);

    expect(JSON.parse(content)).toEqual(
      expect.objectContaining({
        paths: { '/lookup': { $ref: '#/components/pathItems/Lookup' } },
        components: { pathItems: { Lookup: { get: { responses: ok } } } },
      }),
    );
  });

  it('copies an example as written, and still walks a property named example (m2)', () => {
    const components: IJsonObject = {
      schemas: {
        Rule: {
          type: 'object',
          required: ['id', 'example'],
          properties: {
            id: { type: 'string', readOnly: true },
            example: {
              type: 'object',
              required: ['id'],
              properties: { id: { type: 'string', readOnly: true } },
            },
          },
          example: { required: ['id'], properties: { id: { readOnly: true } } },
        },
      },
    };
    const decorated = { ...spec, bundledDocument: { ...spec.bundledDocument, components } };

    expect(JSON.parse(service.build(decorated).content)).toMatchObject({
      components: {
        schemas: {
          Rule: {
            required: ['example'],
            properties: { example: { required: [] } },
            example: { required: ['id'] },
          },
        },
      },
    });
  });

  it('writes the same bytes on a second run', () => {
    expect(service.build(spec)).toEqual(service.build(spec));
  });

  it('the mock spec keeps a 3.1 type: [string, "null"] as written', async () => {
    const { specLoaderService } = createOpenapiModule(
      yamlSourceService,
      new NodeRemoteDocumentFetcher(null),
    );
    const path = fileURLToPath(
      new URL('../../../../test/fixtures/openapi/nullable-31.yaml', import.meta.url),
    );
    const nullableSpec = await specLoaderService.load(
      {
        specPaths: [path],
        allowRemoteRefs: false,
        readPaths: [],
        transforms: [],
        configPositions: null,
      },
      new DiagnosticCollector(diagnosticCatalogue),
    );
    if (nullableSpec === null) {
      throw new Error('nullable-31.yaml did not load');
    }

    const { content } = service.build(nullableSpec);

    expect(JSON.parse(content)).toEqual(yamlSourceService.parse(path, readFileSync(path)).data);
    expect(content).toMatch(/"closedAt": \{\s+"type": \[\s+"string",\s+"null"\s+\]/);
    expect(content).not.toContain('"nullable"');
  });
});
