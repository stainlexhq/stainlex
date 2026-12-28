import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import type { IBuildOutcome } from '../interfaces/i-build-outcome.js';
import { createAcmeBuildRequest } from './acme-model.spec-support.js';

const core = createStainlexCore({
  clock: { now: () => new Date(0) },
  random: { nextFloat: () => 0.5 },
});

/** A config whose one method is bound to `get /books`, so `get /authors` is not used. */
const booksConfig = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'resources:',
  '  books:',
  '    methods:',
  '      list: get /books',
  'targets:',
  '  typescript: { package_name: acme }',
  '',
].join('\n');

/**
 * Writes a spec with a used `get /books` and an unused `get /authors`.
 *
 * @param bookSchema - the schema of the used endpoint's response, in flow style.
 * @param authorSchema - the schema of the unused endpoint's response, in flow style.
 * @param components - the lines of `components.schemas`, indented four spaces.
 * @returns the spec's text.
 */
function librarySpec(
  bookSchema: string,
  authorSchema: string,
  components: readonly string[] = [],
): string {
  const operation = (schema: string): string =>
    `{ responses: { '200': { description: OK, content: { application/json: { schema: ${schema} } } } } }`;
  return [
    'openapi: 3.0.3',
    'info: { title: Library, version: 1.0.0 }',
    'paths:',
    '  /books:',
    `    get: ${operation(bookSchema)}`,
    '  /authors:',
    `    get: ${operation(authorSchema)}`,
    'components:',
    '  schemas:',
    '    Book: { type: object, properties: { id: { type: string } } }',
    ...components,
    '',
  ].join('\n');
}

const book = "{ $ref: '#/components/schemas/Book' }";
const missing = "{ $ref: '#/components/schemas/Missing' }";

describe('a broken $ref no method uses (F1, D240)', () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'stainlex-broken-reference-'));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  /**
   * Lints a spec under a config.
   *
   * @param spec - the spec's text.
   * @param config - the config's text.
   * @returns the run's outcome.
   */
  async function lint(spec: string, config = booksConfig): Promise<IBuildOutcome> {
    writeFileSync(join(directory, 'openapi.yml'), spec);
    writeFileSync(join(directory, 'stainlex.yml'), config);
    return core.lint(createAcmeBuildRequest(directory));
  }

  /**
   * Lints a spec and keeps its broken-reference findings.
   *
   * @param spec - the spec's text.
   * @param config - the config's text.
   * @returns the `OAS/ReferenceNotFound` findings, in output order.
   */
  async function findBrokenReferences(spec: string, config?: string): Promise<IDiagnostic[]> {
    const { diagnostics } = await lint(spec, config);
    return diagnostics.filter(({ code }) => code === 'OAS/ReferenceNotFound');
  }

  it('is an OAS/ReferenceNotFound Warning at the $ref, in an endpoint no method is bound to', async () => {
    const { diagnostics, isFailing } = await lint(librarySpec(book, missing));

    expect(isFailing).toBe(false);
    expect(diagnostics.filter(({ code }) => code === 'OAS/ReferenceNotFound')).toEqual([
      expect.objectContaining({
        severity: DiagnosticSeverity.warning,
        message:
          "The reference '#/components/schemas/Missing' points at nothing, or at the wrong kind of node, in this spec.",
      }),
    ]);
    expect(diagnostics.find(({ code }) => code === 'OAS/ReferenceNotFound')).toMatchObject({
      location: {
        spec: {
          line: 7,
          jsonPointer: '/paths/~1authors/get/responses/200/content/application~1json/schema/$ref',
        },
      },
    });
  });

  it('is found in a component nothing refers to, and under a property named like a payload key', async () => {
    const findings = await findBrokenReferences(
      librarySpec(book, book, [
        '    Shelf:',
        '      type: object',
        '      properties:',
        "        default: { $ref: '#/components/schemas/Missing' }",
      ]),
    );

    expect(findings.map(({ location }) => location.spec?.jsonPointer)).toEqual([
      '/components/schemas/Shelf/properties/default/$ref',
    ]);
  });

  it('is reported once however many times the spec writes it', async () => {
    const findings = await findBrokenReferences(
      librarySpec(book, missing, [`    Shelf: { type: array, items: ${missing} }`]),
    );

    expect(findings).toHaveLength(1);
  });

  it('stays one Error when a method uses it too', async () => {
    const findings = await findBrokenReferences(librarySpec(missing, missing));

    expect(findings.map(({ severity }) => severity)).toEqual([DiagnosticSeverity.error]);
  });

  it('is found in the examples map of a media type', async () => {
    const findings = await findBrokenReferences(
      `${librarySpec(book, book)}  responses:
    Sample:
      description: OK
      content: { application/json: { examples: { one: { $ref: '#/components/examples/Missing' } } } }
`,
    );

    expect(findings.map(({ severity }) => severity)).toEqual([DiagnosticSeverity.warning]);
  });

  it('is reported when no endpoint is bound to a method, which stops the run', async () => {
    const findings = await findBrokenReferences(
      librarySpec(book, missing),
      booksConfig.replace('      list: get /books', '      list: get /nothing'),
    );

    expect(findings.map(({ severity }) => severity)).toEqual([DiagnosticSeverity.warning]);
  });

  it('is not read from an example, a default or an extension, which hold data', async () => {
    const data = "{ $ref: '#/nowhere' }";
    const findings = await findBrokenReferences(
      librarySpec(book, book, [
        `    Shelf: { type: object, example: ${data}, default: ${data}, x-note: ${data} }`,
      ]),
    );

    expect(findings).toEqual([]);
  });

  it('is not read from an extension of a paths, responses or callbacks map', async () => {
    const findings = await findBrokenReferences(
      librarySpec(book, book).replace(
        'paths:',
        "paths:\n  x-note: { $ref: '#/nowhere' }\n  /shelves:\n    get: { responses: { x-note: { $ref: '#/nowhere' }, '200': { description: OK } } }",
      ),
    );

    expect(findings).toEqual([]);
  });

  it('is read at a link, not in the data the link sends', async () => {
    const findings = await findBrokenReferences(
      `${librarySpec(book, book)}  responses:
    Sample:
      description: OK
      links:
        data: { operationId: listBooks, parameters: { id: { $ref: '#/nowhere' } }, requestBody: { $ref: '#/nowhere' } }
        broken: { $ref: '#/components/links/Missing' }
`,
    );

    expect(findings.map(({ location }) => location.spec?.jsonPointer)).toEqual([
      '/components/responses/Sample/links/broken/$ref',
    ]);
  });

  it('is not looked for below a schema with its own $id, whose references start at that schema', async () => {
    const findings = await findBrokenReferences(
      librarySpec(book, book, [
        '    Shelf:',
        '      $id: https://example.com/shelf',
        '      $defs: { Row: { type: string } }',
        "      properties: { row: { $ref: '#/$defs/Row' } }",
      ]).replace('openapi: 3.0.3', 'openapi: 3.1.0'),
    );

    expect(findings).toEqual([]);
  });

  it('leaves a resolving reference and a remote one alone', async () => {
    const { diagnostics } = await lint(
      librarySpec(book, "{ $ref: 'https://example.com/author.yaml' }"),
    );

    expect(
      diagnostics.map(({ code }) => code).filter((code) => code.includes('Reference')),
    ).toEqual(['Schema/ExternalReference']);
  });
});
