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
    expect(messages.some((message) => message.includes('x-readme.headers are not written'))).toBe(
      true,
    );
  });

  it('raises Import/PartialMapping for hand-written code-samples', () => {
    const { collector } = convert(
      parseSpec('openapi: 3.0.3\ninfo: { title: A, version: 1 }\nx-readme:\n  code-samples: []\n'),
    );

    expect(collector.list().map(({ code }) => code)).toEqual(['Import/PartialMapping']);
  });

  it('reads the older top-level docs-only forms', () => {
    const { fragments, collector } = convert(
      parseSpec('openapi: 3.0.3\ninfo: { title: A, version: 1 }\nx-explorer-enabled: false\n'),
    );

    expect(fragments).toEqual([]);
    expect(collector.list().map(({ code }) => code)).toEqual(['Import/NotImported']);
  });

  it('writes only documented config keys, and declares them', () => {
    expect(readmeAnnotationRules.flatMap(({ configKeys }) => configKeys)).toEqual([
      'openapi.code_samples',
      'openapi.code_sample_languages',
    ]);
  });
});
