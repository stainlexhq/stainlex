import { type IJsonObject, isJsonArray, isJsonObject, type JsonValue } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';

import { AnnotationPlacement } from '../enums/annotation-placement.enum.js';
import type { IAnnotationRule } from '../interfaces/i-annotation-rule.js';
import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import { reportNotImported, reportPartialMapping } from '../services/import-finding.js';
import { codeSampleLanguageNames } from './code-sample-language-names.constant.js';

/** The spec extension ReadMe reads its settings from, at the document root. */
export const readmeExtensionName = 'x-readme';

/** The `x-readme` settings stainlex maps; every other setting is docs-only. */
const samplesLanguagesSetting = 'samples-languages';
const codeSamplesSetting = 'code-samples';
const headersSetting = 'headers';
const mappedSettings: readonly string[] = [
  samplesLanguagesSetting,
  codeSamplesSetting,
  headersSetting,
];

/** The older top-level spellings of ReadMe's docs-only flags (ReadMe OpenAPI extensions page). */
const legacyDocsOnlyExtensions: readonly string[] = ['x-explorer-enabled', 'x-proxy-enabled'];

const readmeReference =
  'https://docs.readme.com/main/docs/openapi-extensions (retrieved 2026-12-24)';
const codeSampleKeys: readonly string[] = ['openapi.code_samples', 'openapi.code_sample_languages'];

/**
 * Turns `x-readme.samples-languages` into the language map, naming each language the table cannot map.
 *
 * @param languages - the setting's value.
 * @param collector - receives one Note for the languages with no stainlex name.
 * @returns the `openapi.code_sample_languages` fragment, or none when no language maps.
 */
function convertSamplesLanguages(
  languages: JsonValue,
  collector: DiagnosticCollector,
): readonly IConfigFragment[] {
  const names = isJsonArray(languages)
    ? languages.filter((name): name is string => typeof name === 'string')
    : [];
  const mapped = names.filter((name) => Object.hasOwn(codeSampleLanguageNames, name));
  const unmapped = names.filter((name) => !mapped.includes(name));
  if (unmapped.length > 0) {
    reportNotImported(
      collector,
      `The ReadMe sample languages ${unmapped.join(', ')} have no stainlex language, so they are not in openapi.code_sample_languages.`,
      'Add them to openapi.code_sample_languages by hand if stainlex writes samples for them.',
      `${readmeReference}; the language-name table is UNCONFIRMED.`,
    );
  }
  if (mapped.length === 0) {
    return [];
  }
  const entries = mapped.map((name): [string, boolean] => [
    codeSampleLanguageNames[name] ?? name,
    true,
  ]);
  return [
    {
      keyPath: ['openapi', 'code_sample_languages'],
      value: Object.fromEntries([...entries].sort(([left], [right]) => left.localeCompare(right))),
    },
  ];
}

/**
 * Converts the `x-readme` object: the ReadMe sample switch and languages map, hand-written samples
 * and headers are reported, and every other setting is one docs-only Note with its count.
 *
 * @param value - the `x-readme` object.
 * @param _pointer - unused: the extension sits on the document root.
 * @param collector - receives the findings.
 * @returns the code-sample fragments, ReadMe's switch first.
 */
function convertReadmeExtension(
  value: JsonValue,
  _pointer: string,
  collector: DiagnosticCollector,
): readonly IConfigFragment[] {
  const settings: IJsonObject = isJsonObject(value) ? value : {};
  if (settings[codeSamplesSetting] !== undefined) {
    reportPartialMapping(
      collector,
      'The hand-written samples in x-readme.code-samples are kept in the spec, and stainlex writes its own beside them; the merge order is not decided.',
      'Check the published spec; whether hand-written samples feed generated snippets is an open maintainer ruling.',
      `${readmeReference}; UNCONFIRMED merge order (m8 challenge item 5).`,
    );
  }
  if (settings[headersSetting] !== undefined) {
    reportNotImported(
      collector,
      'x-readme.headers are not written to client_settings.default_headers: they may be docs-only headers.',
      'If they are headers the API needs, add them to client_settings.default_headers.',
      `${readmeReference}; the importer cannot tell API headers from docs-only ones.`,
    );
  }
  const docsOnly = Object.keys(settings).filter((name) => !mappedSettings.includes(name));
  if (docsOnly.length > 0) {
    reportNotImported(
      collector,
      `${String(docsOnly.length)} x-readme settings only change the ReadMe site (${docsOnly.join(', ')}).`,
      'Nothing to do: they stay in the spec for ReadMe.',
      `${readmeReference}; docs-only settings.`,
    );
  }
  return [
    { keyPath: ['openapi', 'code_samples'], value: { readme: true } },
    ...convertSamplesLanguages(settings[samplesLanguagesSetting] ?? null, collector),
  ];
}

/**
 * The `x-readme` rows of the spec bootstrap (M19 design appendix §6.1): ReadMe keeps no local
 * file, so a spec that carries `x-readme` is mapped by content, with no flag and no adapter.
 *
 * @remarks
 * `openapi.code_samples.readme` is set whenever the spec carries `x-readme`, so stainlex keeps the
 * ReadMe page fed with SDK snippets (F36, which writes `x-readme.samples-languages`).
 */
export const readmeAnnotationRules: readonly IAnnotationRule[] = [
  {
    extensionName: readmeExtensionName,
    placement: AnnotationPlacement.document,
    configKeys: codeSampleKeys,
    convert: convertReadmeExtension,
  },
  ...legacyDocsOnlyExtensions.map((extensionName): IAnnotationRule => ({
    extensionName,
    placement: AnnotationPlacement.document,
    configKeys: [],
    convert: (_value, _pointer, collector): readonly IConfigFragment[] => {
      reportNotImported(
        collector,
        `${extensionName} only changes the ReadMe site.`,
        'Nothing to do: it stays in the spec for ReadMe.',
        `${readmeReference}; docs-only setting.`,
      );
      return [];
    },
  })),
];
