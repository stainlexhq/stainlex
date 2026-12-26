import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { createConfigModule, type IJsonObject, isJsonObject, isJsonValue } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { type IPointerPositionIndex, SpecPointerService } from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { createSpecAnnotationConversionService } from '../annotation.wiring.js';
import { readmeAnnotationRules } from './readme-annotation-rules.constant.js';

const { yamlSourceService } = createSourcePositionsModule();
const engine = createSpecAnnotationConversionService(
  createConfigModule(yamlSourceService),
  new SpecPointerService(),
);
const noPositions: IPointerPositionIndex = { positionOf: () => null, configOriginOf: () => null };
const fixture = fileURLToPath(
  new URL('../../../../test/fixtures/import/readme/x-readme/openapi.yaml', import.meta.url),
);

/** Parses spec text, as the loader's bundled document. */
function parseSpec(text: string): IJsonObject {
  const { data } = yamlSourceService.parse('/repo/openapi.yaml', new TextEncoder().encode(text));
  if (!isJsonValue(data) || !isJsonObject(data)) {
    throw new Error('the spec is not a mapping');
  }
  return data;
}

/** Converts a spec's `x-readme` rows. */
function convert(document: IJsonObject): {
  fragments: ReturnType<typeof engine.convert>;
  collector: DiagnosticCollector;
} {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const fragments = engine.convert(
    { document, positions: noPositions, rules: readmeAnnotationRules },
    collector,
  );
  return { fragments, collector };
}

describe('readmeAnnotationRules', () => {
  it('sets the ReadMe sample switch and the mapped languages', () => {
    const { fragments, collector } = convert(parseSpec(readFileSync(fixture, 'utf8')));

    expect(fragments).toEqual([
      { keyPath: ['openapi', 'code_samples'], value: { readme: true } },
      {
        keyPath: ['openapi', 'code_sample_languages'],
        value: { python: true, typescript: true },
      },
    ]);
    const declared = readmeAnnotationRules.flatMap(({ configKeys }) => configKeys);
    expect(fragments.every(({ keyPath }) => declared.includes(keyPath.join('.')))).toBe(true);
    expect(collector.list().map(({ code }) => code)).toEqual([
      'Import/NotImported',
      'Import/NotImported',
      'Import/NotImported',
    ]);
  });

  it('counts the docs-only settings in one Note and names the unmapped language', () => {
    const { collector } = convert(parseSpec(readFileSync(fixture, 'utf8')));
    const messages = collector.list().map(({ message }) => message);

    expect(
      messages.some((message) =>
        message.includes(
          '2 x-readme settings only change the ReadMe site (explorer-enabled, proxy-enabled)',
        ),
      ),
    ).toBe(true);
    expect(
      messages.some((message) => message.includes('languages swift have no stainlex language')),
    ).toBe(true);
    expect(messages.some((message) => message.includes('x-readme.headers is not written'))).toBe(
      true,
    );
  });

  it('raises Import/PartialMapping for code-samples on an operation, where ReadMe reads them', () => {
    const { fragments, collector } = convert(
      parseSpec(
        [
          'openapi: 3.0.3',
          'info: { title: A, version: 1 }',
          'paths:',
          '  /pets:',
          '    get:',
          '      x-readme:',
          '        code-samples: [{ language: curl, code: curl }]',
          '      responses:',
          '        "200": { description: ok }',
          '',
        ].join('\n'),
      ),
    );

    expect(fragments).toEqual([]);
    expect(collector.list().map(({ code }) => code)).toEqual(['Import/PartialMapping']);
    expect(collector.list()[0]?.message).toContain('/paths/~1pets/get');
  });

  it('maps the top-level x-samples-languages like x-readme.samples-languages', () => {
    const { fragments, collector } = convert(
      parseSpec(
        'openapi: 3.0.3\ninfo: { title: A, version: 1 }\nx-samples-languages: [python, shell]\n',
      ),
    );

    expect(fragments).toEqual([
      { keyPath: ['openapi', 'code_samples'], value: { readme: true } },
      { keyPath: ['openapi', 'code_sample_languages'], value: { python: true } },
    ]);
    expect(collector.list().map(({ code }) => code)).toEqual(['Import/NotImported']);
  });

  it('reads the top-level docs-only spellings', () => {
    const { fragments, collector } = convert(
      parseSpec(
        'openapi: 3.0.3\ninfo: { title: A, version: 1 }\nx-explorer-enabled: false\nx-metrics-enabled: false\n',
      ),
    );

    expect(fragments).toEqual([]);
    expect(collector.list().map(({ code }) => code)).toEqual([
      'Import/NotImported',
      'Import/NotImported',
    ]);
  });

  it('leaves the samples init converts to the conversion, and names no open ruling (review M1)', () => {
    const { collector } = convert(
      parseSpec(
        [
          'openapi: 3.0.3',
          'info: { title: A, version: 1 }',
          'paths:',
          '  /pets:',
          '    get:',
          '      x-code-samples: [{ lang: python, source: sample }]',
          '      x-readme: { code-samples: [{ language: curl, code: curl }] }',
          '      responses: { "204": { description: ok } }',
          '',
        ].join('\n'),
      ),
    );

    expect(collector.list()).toHaveLength(1);
    expect(collector.list()[0]?.message).toContain('x-readme.code-samples');
    expect(collector.list()[0]?.fix).toContain('x-stainless-snippets');
    expect(collector.list()[0]?.fix).not.toContain('ruling');
  });

  it('declares the code-sample keys on the rows that write them, and none on the rest', () => {
    const writers = readmeAnnotationRules.filter(({ configKeys }) => configKeys.length > 0);

    expect(writers.map(({ extensionName }) => extensionName)).toEqual([
      'x-readme',
      'x-samples-languages',
    ]);
    expect(writers.flatMap(({ configKeys }) => configKeys)).toEqual([
      'openapi.code_samples',
      'openapi.code_sample_languages',
      'openapi.code_samples',
      'openapi.code_sample_languages',
    ]);
  });
});
