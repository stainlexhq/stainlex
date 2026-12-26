import type {
  IJsonObject,
  IOpenApiPublicationModel,
  IOpenApiPublishedFileModel,
} from '@stainlex/sdk-model';
import { load as loadYaml11 } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { parse, parseDocument } from 'yaml';

import { CodeSampleProvider } from '../enums/code-sample-provider.enum.js';
import type { ICodeSampleSource } from '../interfaces/i-code-sample-source.js';
import { CodeSampleService } from './code-sample.service.js';
import { CodeSampleFieldService } from './code-sample-field.service.js';
import { CodeSampleSettingsService } from './code-sample-settings.service.js';
import { PublishedFileService } from './published-file.service.js';
import { SpecDocumentService } from './spec-document.service.js';
import { SpecDocumentUpdateService } from './spec-document-update.service.js';
import { SpecLayoutService } from './spec-layout.service.js';
import { SpecTextService } from './spec-text.service.js';

const specDocumentService = new SpecDocumentService(new SpecLayoutService());
const publishedFileService = new PublishedFileService({
  codeSampleService: new CodeSampleService(
    new CodeSampleSettingsService(),
    new CodeSampleFieldService(),
  ),
  specDocumentService,
  specDocumentUpdateService: new SpecDocumentUpdateService(specDocumentService),
  specTextService: new SpecTextService(),
});

/** A spec whose values a careless copy would change. */
const hostileSpec = `# The Acme API
openapi: 3.1.0
info: {title: Acme, version: "1.10"} # inline
x-switch: on
yes: no
x-date: 2020-01-01
x-time: 12:30:45
x-octal: 0o17
x-version: 1.10
x-null: ~
x-limits:
  maximum: 9223372036854775807
  minimum: -9223372036854775808
  ratio: 0.12345678901234567890
paths:
  # The pets
  /pets:
    get:
      description: |
        First line

          indented line
        last line${'  '}
      summary: >-
        a folded
        summary: with a colon
      responses:
        default: {$ref: '#/components/responses/Error'}
        "404": {description: 'It''s gone'}
        200: {description: "tab\\tnull\\u0000 end"}
`;

/** Builds a publication of one input file; the data documents are what the loader would hold. */
function buildPublication(
  text: string,
  overrides: Partial<IOpenApiPublicationModel> = {},
): IOpenApiPublicationModel {
  const data = parse(text, { uniqueKeys: false }) as IJsonObject;
  return {
    sourceDocument: { path: 'openapi.yml', text },
    untransformedDocument: data,
    transformedDocument: data,
    exactNumbers: [],
    files: [],
    hasTransforms: false,
    codeSamples: null,
    ...overrides,
  };
}

/** Names a file with the features it takes. */
function namedFile(fileName: string, ...features: string[]): IOpenApiPublishedFileModel {
  return {
    fileName,
    hasTransforms: features.includes('transforms'),
    hasCodeSamples: features.includes('code-samples'),
  };
}

/** Writes one file named `fileName` from a spec whose transforms gave `transformedDocument`. */
function writeTransformed(
  text: string,
  transformedDocument: IJsonObject,
  overrides: Partial<IOpenApiPublicationModel> = {},
  fileName = 'docs.yml',
): string {
  const [file] = publishedFileService.buildFiles(
    buildPublication(text, {
      transformedDocument,
      hasTransforms: true,
      files: [namedFile(fileName, 'transforms')],
      ...overrides,
    }),
    null,
  );
  return file?.content ?? '';
}

describe('PublishedFileService (F32, M20 task 1556)', () => {
  /** Code samples are on, and the SDKJSON has none. */
  const noSnippets: ICodeSampleSource = {
    sdkJson: {
      name: 'acme',
      kind: 'spec',
      security_schemes: [],
      resources: {},
      diagnostics: {},
      metadata: {},
      readme: {},
      decls: {},
      snippets: {},
      snippetResponses: {},
      docs: { languages: [] },
    },
    settings: {
      providers: [CodeSampleProvider.xCodeSamples],
      languages: [],
      endpointsWithoutHttp: new Set(),
      skippedMethodPaths: new Set(),
    },
  };

  it('writes the three default files', () => {
    const files = publishedFileService.buildFiles(
      buildPublication(hostileSpec, { hasTransforms: true }),
      noSnippets,
    );

    expect(files.map(({ path }) => path)).toEqual([
      'openapi.yml',
      'openapi.with-transforms.yml',
      'openapi.with-code-samples.yml',
    ]);
  });

  it('writes only the input when the config sets no transforms and no code samples', () => {
    const paths = (text: string): string[] =>
      publishedFileService.buildFiles(buildPublication(text), null).map(({ path }) => path);

    expect(paths(hostileSpec)).toEqual(['openapi.yml']);
    expect(paths('{"openapi": "3.1.0"}')).toEqual(['openapi.json']);
  });

  it('writes only the custom files when options.files is set', () => {
    const files = publishedFileService.buildFiles(
      buildPublication('openapi: 3.1.0\n', {
        hasTransforms: true,
        transformedDocument: { openapi: '3.1.0', 'x-added': true },
        files: [namedFile('docs.yml', 'code-samples', 'transforms'), namedFile('plain.yml')],
      }),
      noSnippets,
    );

    expect(files).toEqual([
      { path: 'docs.yml', content: 'openapi: 3.1.0\nx-added: true\n' },
      { path: 'plain.yml', content: 'openapi: 3.1.0\n', isVerbatim: true },
    ]);
  });

  it('writes byte-identical files twice', () => {
    const publication = buildPublication(hostileSpec, { hasTransforms: true });

    expect(publishedFileService.buildFiles(publication, noSnippets)).toEqual(
      publishedFileService.buildFiles(publication, noSnippets),
    );
  });

  it.each([
    ['YAML', '\uFEFF# note\r\nopenapi: 3.1.0\r\nx: &a {b: 1}\r\ny: *a', 'openapi.yml'],
    ['JSON', '{ "openapi":"3.1.0",\r\n\t"x": 1.0 }', 'openapi.json'],
  ])('copies a %s input as it is', (_format, text, path) => {
    expect(publishedFileService.buildFiles(buildPublication(text), null)).toEqual([
      { path, content: text, isVerbatim: true },
    ]);
  });

  it('keeps every value, key order, number and comment of a YAML input in a changed file', () => {
    const data = parse(hostileSpec) as IJsonObject;
    const text = writeTransformed(hostileSpec, { ...data, 'x-added': 1 });

    expect(parse(text)).toEqual({ ...data, 'x-added': 1 });
    expect(text).toContain('# The Acme API');
    expect(text).toContain('# The pets');
    expect(text).toContain('maximum: 9223372036854775807\n');
    expect(text).toContain('minimum: -9223372036854775808\n');
    expect(text).toContain('ratio: 0.12345678901234567890\n');
    expect(text).toContain('x-version: 1.10\n');
    expect(text.indexOf('default:')).toBeLessThan(text.indexOf('"404":'));
    expect(text.indexOf('"404":')).toBeLessThan(text.indexOf('200:'));
  });

  it('quotes what a YAML 1.1 reader takes for a boolean or a date', () => {
    const data = parse(hostileSpec) as IJsonObject;
    const text = writeTransformed(hostileSpec, { ...data, 'x-added': 'off' });

    expect(parse(text, { version: '1.1' })).toMatchObject({
      'x-switch': 'on',
      yes: 'no',
      'x-date': '2020-01-01',
      'x-added': 'off',
    });
  });

  it('writes JSON for a .json name, with its key order and its numbers', () => {
    const text = writeTransformed(hostileSpec, parse(hostileSpec) as IJsonObject, {}, 'docs.json');

    expect(JSON.parse(text)).toEqual(parse(hostileSpec));
    expect(text).toContain('"maximum": 9223372036854775807,');
    expect(text).toContain('"ratio": 0.12345678901234567890');
    expect(text).toContain('"x-octal": 15,');
    expect(text.indexOf('"default"')).toBeLessThan(text.indexOf('"404"'));
    expect(text.indexOf('"404"')).toBeLessThan(text.indexOf('"200"'));
  });

  it('writes a JSON input as block YAML with the same values', () => {
    const spec = {
      openapi: '3.1.0',
      'x-switch': 'on',
      'x-date': '2020-01-01',
      'x-number': '12',
      text: 'one\ntwo: #three\n',
      responses: { default: {}, tags: [] },
    };
    const text = writeTransformed(JSON.stringify(spec), spec);

    expect(parse(text)).toEqual(spec);
    expect(text.startsWith('openapi: 3.1.0\nx-switch: "on"\n')).toBe(true);
    expect(text).toContain('text: |\n  one\n  two: #three\n');
  });

  it('changes one use of an anchor without changing the others', () => {
    const spec = 'a: &shared {b: 1, c: &inner [2]}\nd: *shared\ne: *inner\n';
    const text = writeTransformed(spec, { a: { b: 1, c: [2] }, d: { b: 9, c: [2] }, e: [2] });

    expect(parse(text)).toEqual({ a: { b: 1, c: [2] }, d: { b: 9, c: [2] }, e: [2] });
    expect(text).not.toMatch(/[&*]/);
  });

  it('puts a renamed key where the old one was, and a moved large number in full', () => {
    const spec = 'a: 1\nold: {maximum: 9223372036854775807}\nz: 2\n';
    const rounded = Number('9223372036854775807');
    const text = writeTransformed(
      spec,
      { a: 1, new: { maximum: rounded }, z: 2 },
      { exactNumbers: [{ value: rounded, text: '9223372036854775807' }] },
    );

    expect(text).toBe('a: 1\nnew:\n  maximum: 9223372036854775807\nz: 2\n');
  });

  it('keeps the notation of the list items a transform leaves alone', () => {
    const spec = 'tags:\n  - 1.10 # first\n  - 2.20\n  - 3.30 # last\n';

    expect(writeTransformed(spec, { tags: [1.1, 3.3] })).toBe(
      'tags:\n  - 1.10 # first\n  - 3.30 # last\n',
    );
    expect(writeTransformed(spec, { tags: [1.1, 2.2, 5, 3.3] })).toBe(
      'tags:\n  - 1.10 # first\n  - 2.20\n  - 5\n  - 3.30 # last\n',
    );
  });

  /** A spec with merge keys: one mapping, a list, one inside another, and a quoted one, which is text. */
  const mergedSpec = `x-common: &common {description: shared, x-a: 1}
x-more: &more
  <<: *common
  x-b: 2
x-list:
  <<: [*more, {x-b: 3, x-c: 4}]
  description: own
x-twice:
  <<: *common
  <<: {x-d: 5}
x-text: {"<<": quoted, value: "<<"}
`;

  it('keeps the merge keys of a YAML input, for a reader that merges', () => {
    const input = loadYaml11(mergedSpec);
    const data = parse(mergedSpec, { uniqueKeys: false }) as IJsonObject;
    const publish = (fileName: string): string =>
      writeTransformed(
        mergedSpec,
        { ...data, 'x-copied': data['x-list'] ?? null },
        { untransformedDocument: data },
        fileName,
      );

    expect(input).toMatchObject({
      'x-list': { description: 'own', 'x-a': 1, 'x-b': 2, 'x-c': 4 },
      'x-twice': { description: 'shared', 'x-a': 1, 'x-d': 5 },
    });
    const copied = (input as IJsonObject)['x-list'];
    expect(loadYaml11(publish('docs.yml'))).toEqual({ ...(input as object), 'x-copied': copied });
    expect(JSON.parse(publish('docs.json'))).toEqual({
      ...(input as object),
      'x-copied': copied,
    });
  });

  it('keeps a "<<" of a JSON input as the text it is', () => {
    const input = '{"x-text": {"<<": {"a": 1}}}';

    expect(loadYaml11(writeTransformed(input, JSON.parse(input) as IJsonObject))).toEqual(
      loadYaml11(input),
    );
  });

  it('keeps a comment with its list item when others are removed, moved or changed', () => {
    const spec = 'x:\n  - a # A\n  - b # B\n  - c # C\n  - {id: 1.10} # D\n  - e # E\n';

    expect(writeTransformed(spec, { x: ['a', 'c', 'e'] })).toBe(
      'x:\n  - a # A\n  - c # C\n  - e # E\n',
    );
    expect(writeTransformed(spec, { x: ['e', 'b', 'c', { id: 1.1, z: 2 }, 'new'] })).toBe(
      'x:\n  - e # E\n  - b # B\n  - c # C\n  - {id: 1.10, z: 2} # D\n  - new\n',
    );
    expect(writeTransformed(spec, { x: ['a', 'b', 'c', { id: 2 }, 'e'] })).toBe(
      spec.replace('1.10', '2'),
    );
  });

  it.each([
    ['flush lists and tight braces', 'tags:\n- name: a\n  x: {b: [1, 2]}\nlist:\n- {c: 1}\n'],
    ['indented lists and padded braces', 'tags:\n  - name: a\n    x: { b: [ 1, 2 ] }\n'],
    ['four columns', 'info:\n    title: a\n    x:\n        b: 1\ntags:\n    - name: a\n'],
  ])('keeps the layout of an input with %s', (_name, spec) => {
    const data = parse(spec) as IJsonObject;

    expect(writeTransformed(spec, { ...data, 'x-added': { a: ['b'] } }).startsWith(spec)).toBe(
      true,
    );
  });

  it('writes an input of several files as one', () => {
    const document = { openapi: '3.1.0', id: Number('9223372036854775807') };
    const publication = buildPublication('', {
      sourceDocument: null,
      untransformedDocument: document,
      transformedDocument: document,
      exactNumbers: [{ value: document.id, text: '9223372036854775807' }],
    });

    expect(publishedFileService.buildFiles(publication, null)).toEqual([
      { path: 'openapi.yml', content: 'openapi: 3.1.0\nid: 9223372036854775807\n' },
    ]);
  });

  it('copies the input for a file whose only feature the config does not set', () => {
    const text = 'openapi:   3.1.0';
    const publication = buildPublication(text, {
      files: [namedFile('docs.yml', 'code-samples', 'transforms')],
    });

    expect(publishedFileService.buildFiles(publication, null)).toEqual([
      { path: 'docs.yml', content: text, isVerbatim: true },
    ]);
  });

  it('writes YAML that parses without an error or a warning', () => {
    const text = writeTransformed(hostileSpec, parse(hostileSpec) as IJsonObject);
    const { errors, warnings } = parseDocument(text);

    expect([...errors, ...warnings]).toEqual([]);
  });
});
