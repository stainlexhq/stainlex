import {
  type IJsonObject,
  isJsonArray,
  isJsonObject,
  type JsonValue,
  languageNames,
} from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import type { ISpecDocument } from '@stainlex/openapi';
import type { YamlEditService } from '@stainlex/source-positions';

import { codeSampleLanguageNames } from '../constants/code-sample-language-names.constant.js';
import { importDiagnosticCodes } from '../constants/import-diagnostic-codes.constant.js';
import type { ICodeSampleConversion } from '../interfaces/i-code-sample-conversion.js';
import type { IOperationCodeSamples } from '../interfaces/i-operation-code-samples.js';
import { reportImportFinding, reportPartialMapping } from './import-finding.js';

/** The vendor extension docs platforms read hand-written samples from, in both spellings. */
const codeSampleExtensions: readonly string[] = ['x-codeSamples', 'x-code-samples'];
/** The Stainless extension a method's own snippets are read from (F36). */
const snippetsExtension = 'x-stainless-snippets';
/** The operations of a path item. */
const httpMethods: readonly string[] = [
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
];
const transformsPath: readonly string[] = ['openapi', 'transforms'];

/**
 * Converts the hand-written `x-codeSamples` of a spec, once at import, into the
 * `x-stainless-snippets` stainlex prints in place of the snippet it would generate (M19, user ruling
 * N2).
 *
 * @remarks
 * - The spec is never edited: each operation with a sample gets one `openapi.transforms` entry in
 *   `stainlex.yml`, where the user can read, change or delete it.
 * - The first sample of a language wins, and a snippet the spec already sets is kept. A sample that
 *   does not convert is counted in one Warning, by language and reason, with the first operation.
 * - A converted snippet is printed as written and never type-checked (ruling R36), so one Note says
 *   to check that it calls the SDK stainlex writes, not the one it was written for.
 */
export class SpecCodeSamplesService {
  /**
   * @param yamlEditService - writes the transforms into the config text.
   */
  public constructor(private readonly yamlEditService: YamlEditService) {}

  /**
   * Adds the transforms to a planned config.
   *
   * @param spec - the spec as the config's own transforms leave it.
   * @param configText - the planned `stainlex.yml`.
   * @param transforms - the `openapi.transforms` the text already holds, which stay first.
   * @param collector - receives the Note and the Warning.
   * @returns the text with one more transform per converted operation; the same text when no sample
   *   converts.
   */
  public apply(
    spec: ISpecDocument,
    configText: string,
    transforms: readonly IJsonObject[],
    collector: DiagnosticCollector,
  ): string {
    const conversions = this.listOperations(spec.bundledDocument).map((operation) =>
      this.convertOperation(operation),
    );
    this.reportConverted(conversions, collector);
    this.reportSkipped(conversions, collector);
    const added = conversions
      .filter(({ snippets }) => snippets.size > 0)
      .map((conversion) => this.toTransform(conversion));
    return added.length === 0
      ? configText
      : this.yamlEditService.setEachIn(configText, [
          { segments: transformsPath, value: [...transforms, ...added] },
        ]);
  }

  /** The operations that carry samples, in spec order. */
  private listOperations(document: IJsonObject): readonly IOperationCodeSamples[] {
    const paths = isJsonObject(document.paths) ? document.paths : {};
    return Object.entries(paths).flatMap(([path, item]) =>
      httpMethods.flatMap((method): IOperationCodeSamples[] => {
        const operation = isJsonObject(item) ? item[method] : undefined;
        if (!isJsonObject(operation)) {
          return [];
        }
        const samples = codeSampleExtensions.flatMap((name) => {
          const value = operation[name];
          return value !== undefined && isJsonArray(value) ? value : [];
        });
        const written = operation[snippetsExtension];
        const writtenLanguages = isJsonObject(written) ? Object.keys(written) : [];
        return samples.length === 0 ? [] : [{ path, method, samples, writtenLanguages }];
      }),
    );
  }

  /** The snippets one operation's samples give, and why each other sample gives none. */
  private convertOperation(operation: IOperationCodeSamples): ICodeSampleConversion {
    const { path, method, samples, writtenLanguages } = operation;
    const snippets = new Map<string, string>();
    const skipReasons: string[] = [];
    for (const sample of samples) {
      const { lang, source } = isJsonObject(sample) ? sample : {};
      const shownLanguage = typeof lang === 'string' ? lang : 'a sample with no lang';
      const language = this.resolveLanguage(lang);
      if (language === null) {
        skipReasons.push(`${shownLanguage}: stainlex reads no hand-written snippet in it`);
      } else if (typeof source !== 'string') {
        skipReasons.push(`${shownLanguage}: its source is not text`);
      } else if (snippets.has(language) || writtenLanguages.includes(language)) {
        skipReasons.push(`${shownLanguage}: the operation already has a ${language} snippet`);
      } else {
        snippets.set(language, source);
      }
    }
    return { path, method, snippets, skipReasons };
  }

  /** The stainlex language of a sample's `lang`, or `null` when there is none. */
  private resolveLanguage(lang: JsonValue | undefined): string | null {
    const name = typeof lang === 'string' ? lang.toLowerCase() : '';
    const language = Object.hasOwn(codeSampleLanguageNames, name)
      ? codeSampleLanguageNames[name]
      : undefined;
    return language !== undefined && languageNames.includes(language) ? language : null;
  }

  /**
   * The transform that sets an operation's snippets. The path is a key of the merged value, never part
   * of the target: JSONPath selects no key that holds a quote or a bracket (`/users('{id}')`), and a
   * transform that selects nothing stops every later one.
   */
  private toTransform({ path, method, snippets }: ICodeSampleConversion): IJsonObject {
    return {
      command: 'merge',
      reason: 'Hand-written x-codeSamples, converted once at import',
      args: {
        target: '$.paths',
        value: { [path]: { [method]: { [snippetsExtension]: Object.fromEntries(snippets) } } },
      },
    };
  }

  /** One Note counting the converted samples, with their languages. */
  private reportConverted(
    conversions: readonly ICodeSampleConversion[],
    collector: DiagnosticCollector,
  ): void {
    const converted = conversions.flatMap(({ snippets }) => [...snippets.keys()]);
    if (converted.length === 0) {
      return;
    }
    const languages = [...new Set(converted)].sort().join(', ');
    reportImportFinding(collector, {
      code: importDiagnosticCodes.guessed,
      severity: DiagnosticSeverity.note,
      message: `${String(converted.length)} hand-written x-codeSamples (${languages}) are now ${snippetsExtension} in openapi.transforms. stainlex prints them as written and never type-checks them.`,
      fix: 'Check that each one calls the SDK stainlex writes. Delete its transform to get a generated snippet instead.',
      reason: 'User ruling N2, and ruling R36: only generated snippets are type-checked',
    });
  }

  /** One Warning counting the samples left out, by language and reason, each with its first operation. */
  private reportSkipped(
    conversions: readonly ICodeSampleConversion[],
    collector: DiagnosticCollector,
  ): void {
    const operationsByReason = new Map<string, string[]>();
    for (const { path, method, skipReasons } of conversions) {
      for (const reason of skipReasons) {
        const operations = operationsByReason.get(reason) ?? [];
        operationsByReason.set(reason, [...operations, `${method} ${path}`]);
      }
    }
    if (operationsByReason.size === 0) {
      return;
    }
    const lines = [...operationsByReason].map(
      ([reason, operations]) =>
        `${reason} (${String(operations.length)}, first at \`${operations[0] ?? ''}\`)`,
    );
    reportPartialMapping(
      collector,
      `Some hand-written x-codeSamples were not converted to ${snippetsExtension}. ${lines.join('; ')}.`,
      'Nothing to do if only your docs platform shows them: they stay in the spec.',
      'User ruling N2: one snippet per operation and language (F36)',
    );
  }
}
