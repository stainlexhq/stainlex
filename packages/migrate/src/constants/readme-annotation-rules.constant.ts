import { type IJsonObject, isJsonArray, isJsonObject, type JsonValue } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';

import { AnnotationPlacement } from '../enums/annotation-placement.enum.js';
import type { IAnnotationRule } from '../interfaces/i-annotation-rule.js';
import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import { reportNotImported, reportPartialMapping } from '../services/import-finding.js';
import { codeSampleLanguageNames } from './code-sample-language-names.constant.js';

/** The spec extension ReadMe reads its settings from; at the root and on an operation. */
const readmeExtensionName = 'x-readme';

/** The `x-readme` settings stainlex maps at the root; every other setting is docs-only. */
const samplesLanguagesSetting = 'samples-languages';
const headersSetting = 'headers';
const mappedSettings: readonly string[] = [samplesLanguagesSetting, headersSetting];
/** The operation-level settings that change the samples of one operation, which no global key can hold. */
const operationSampleSettings: readonly string[] = [samplesLanguagesSetting, 'code-samples'];

/**
 * ReadMe's other settings as top-level `x-<name>` spellings. The page says any setting may be
 * written this way (https://docs.readme.com/main/docs/openapi-extensions, retrieved 2026-12-25);
 * only `x-explorer-enabled`, `x-proxy-enabled` and `x-samples-languages` are shown as examples, so
 * the rest follow from that rule and are UNCONFIRMED. All are docs-only.
 */
const legacyDocsOnlyExtensions: readonly string[] = [
  'x-apply-endpoint-order',
  'x-apply-tag-changes',
  'x-explorer-enabled',
  'x-metrics-enabled',
  'x-oauth-options',
  'x-parameter-ordering',
  'x-proxy-enabled',
];

const readmeReference =
  'https://docs.readme.com/main/docs/openapi-extensions (retrieved 2026-12-25)';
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

/** The ReadMe sample switch, which the importer sets whenever the spec carries a ReadMe setting. */
const readmeSwitch: IConfigFragment = {
  keyPath: ['openapi', 'code_samples'],
  value: { readme: true },
};

/**
 * Converts the root `x-readme` object: the ReadMe sample switch and languages map; headers are
 * reported, and every other setting is one docs-only Note with its count.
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
  if (settings[headersSetting] !== undefined) {
    reportHeaders(collector, 'x-readme.headers');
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
    readmeSwitch,
    ...convertSamplesLanguages(settings[samplesLanguagesSetting] ?? null, collector),
  ];
}

/** The Note for ReadMe's static headers: they may be docs-only, so they are not written to the client. */
function reportHeaders(collector: DiagnosticCollector, name: string): void {
  reportNotImported(
    collector,
    `${name} is not written to client_settings.default_headers: they may be docs-only headers.`,
    'If they are headers the API needs, add them to client_settings.default_headers.',
    `${readmeReference}; the importer cannot tell API headers from docs-only ones.`,
  );
}

/**
 * Converts `x-readme` on one operation. ReadMe reads `code-samples` there only, and its sample
 * languages per operation; neither fits a global key, so each is `Import/PartialMapping`, and every
 * other setting is a docs-only Note.
 *
 * @param value - the operation's `x-readme` object.
 * @param pointer - the operation's JSON pointer.
 * @param collector - receives the findings.
 * @returns nothing: the settings are reported, not mapped.
 */
function convertOperationReadmeExtension(
  value: JsonValue,
  pointer: string,
  collector: DiagnosticCollector,
): readonly IConfigFragment[] {
  const names = Object.keys(isJsonObject(value) ? value : {});
  const sampleNames = names.filter((name) => operationSampleSettings.includes(name));
  if (sampleNames.length > 0) {
    reportPartialMapping(
      collector,
      `${pointer} sets x-readme.${sampleNames.join(', x-readme.')} for one operation: the hand-written samples stay in the spec and stainlex writes its own beside them, and one operation's languages are not a global setting.`,
      'Check the published spec; whether hand-written samples feed generated snippets is an open maintainer ruling.',
      `${readmeReference}; UNCONFIRMED merge order (m8 challenge item 5).`,
    );
  }
  const docsOnly = names.filter((name) => !operationSampleSettings.includes(name));
  if (docsOnly.length > 0) {
    reportNotImported(
      collector,
      `${pointer} sets ${String(docsOnly.length)} x-readme settings that only change the ReadMe site (${docsOnly.join(', ')}).`,
      'Nothing to do: they stay in the spec for ReadMe.',
      `${readmeReference}; docs-only settings.`,
    );
  }
  return [];
}

/** A row that reports a top-level docs-only `x-<name>` setting and maps nothing. */
function docsOnlyRow(extensionName: string, placement: AnnotationPlacement): IAnnotationRule {
  return {
    extensionName,
    placement,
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
  };
}

/**
 * The `x-readme` rows of the spec bootstrap (M19 design appendix §6.1): ReadMe keeps no local
 * file, so a spec that carries `x-readme`, or a top-level spelling of one of its settings, is
 * mapped by content, with no flag and no adapter.
 *
 * @remarks
 * `openapi.code_samples.readme` is set whenever the root carries a ReadMe sample setting, so
 * stainlex keeps the ReadMe page fed with SDK snippets (F36, which writes `x-readme.samples-languages`).
 * ReadMe documents `code-samples` on operations only, so that is where it is read.
 */
export const readmeAnnotationRules: readonly IAnnotationRule[] = [
  {
    extensionName: readmeExtensionName,
    placement: AnnotationPlacement.document,
    configKeys: codeSampleKeys,
    convert: convertReadmeExtension,
  },
  {
    extensionName: 'x-samples-languages',
    placement: AnnotationPlacement.document,
    configKeys: codeSampleKeys,
    convert: (value, _pointer, collector): readonly IConfigFragment[] => [
      readmeSwitch,
      ...convertSamplesLanguages(value, collector),
    ],
  },
  {
    extensionName: 'x-headers',
    placement: AnnotationPlacement.document,
    configKeys: [],
    convert: (_value, _pointer, collector): readonly IConfigFragment[] => {
      reportHeaders(collector, 'x-headers');
      return [];
    },
  },
  ...legacyDocsOnlyExtensions.map((name) => docsOnlyRow(name, AnnotationPlacement.document)),
  {
    extensionName: readmeExtensionName,
    placement: AnnotationPlacement.operation,
    configKeys: [],
    convert: convertOperationReadmeExtension,
  },
  ...['x-code-samples', 'x-samples-languages'].map((name): IAnnotationRule => ({
    extensionName: name,
    placement: AnnotationPlacement.operation,
    configKeys: [],
    convert: (_value, pointer, collector): readonly IConfigFragment[] => {
      reportPartialMapping(
        collector,
        `${pointer} sets ${name} for one operation: the hand-written samples stay in the spec and stainlex writes its own beside them.`,
        'Check the published spec; whether hand-written samples feed generated snippets is an open maintainer ruling.',
        `${readmeReference}; UNCONFIRMED merge order (m8 challenge item 5).`,
      );
      return [];
    },
  })),
];
