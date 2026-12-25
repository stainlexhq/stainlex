import { isDeepStrictEqual } from 'node:util';

import { type Document, isMap, isNode, isSeq, type YAMLMap, type YAMLSeq } from 'yaml';

import {
  codeSamplesField,
  hyphenatedCodeSamplesField,
  readmeField,
  readmeLanguagesField,
  readmeSamplesField,
  snippetsField,
} from '../constants/code-sample-fields.constant.js';
import { resolveSampleLanguage } from '../constants/code-sample-language.constant.js';
import { toKeyText } from '../constants/document-key.constant.js';
import { CodeSampleProvider } from '../enums/code-sample-provider.enum.js';
import type { ICodeSample } from '../interfaces/i-code-sample.js';

/**
 * Adds an operation's samples to the field a docs tool reads (F36).
 *
 * @remarks
 * What the user wrote in a field stays as it is and comes first, and a language it already covers
 * gets no generated sample, so none is listed twice. A field that does not have the shape the docs
 * tool documents is left alone.
 */
export class CodeSampleFieldService {
  /**
   * Adds the samples to one operation.
   *
   * @param document - the document the operation is in.
   * @param operation - the operation; changed in place.
   * @param provider - whose field to write.
   * @param samples - the samples, one per language.
   */
  addSamples(
    document: Document,
    operation: YAMLMap,
    provider: CodeSampleProvider,
    samples: readonly ICodeSample[],
  ): void {
    switch (provider) {
      case CodeSampleProvider.xCodeSamples:
        this.addCodeSamples(document, operation, samples);
        break;
      case CodeSampleProvider.readme:
        this.addReadmeSamples(document, operation, samples);
        break;
      case CodeSampleProvider.stainless:
        this.addSnippets(document, operation, samples);
        break;
    }
  }

  /** Writes `x-codeSamples`: a list of `{lang, source}`. */
  private addCodeSamples(
    document: Document,
    operation: YAMLMap,
    samples: readonly ICodeSample[],
  ): void {
    this.adoptHyphenatedSamples(document, operation);
    this.addEntries(
      document,
      this.resolveList(document, operation, codeSamplesField),
      'lang',
      samples.map(({ language, source }) => ({
        lang: resolveSampleLanguage(language).sampleName,
        source,
      })),
    );
  }

  /** Adds the entries whose language, named under `languageKey`, the list does not cover yet. */
  private addEntries(
    document: Document,
    list: YAMLSeq | null,
    languageKey: string,
    entries: ReadonlyArray<Readonly<Record<string, string>>>,
  ): void {
    const languages = this.listLanguages(list, languageKey);
    const addedEntries = entries.filter(
      (entry) => !languages.has(resolveSampleLanguage(entry[languageKey] ?? '').language),
    );
    list?.items.push(...addedEntries.map((entry) => document.createNode(entry)));
  }

  /**
   * Reads a hand-written `x-code-samples` as `x-codeSamples`: it is renamed where it stands or, when
   * the operation has both, its other samples are added to the list. One in ReadMe's shape, with
   * `code` in place of `source`, is ReadMe's own and stays.
   */
  private adoptHyphenatedSamples(document: Document, operation: YAMLMap): void {
    const pair = operation.items.find(({ key }) => toKeyText(key) === hyphenatedCodeSamplesField);
    const samples = pair?.value;
    if (pair === undefined || !isSeq(samples)) {
      return;
    }
    if (!samples.items.every((sample) => isMap(sample) && sample.has('source'))) {
      return;
    }
    const written = operation.get(codeSamplesField, true);
    if (written === undefined) {
      pair.key = document.createNode(codeSamplesField);
    } else if (isSeq(written)) {
      const values = written.items.map((item) => this.toValue(document, item));
      written.items.push(
        ...samples.items.filter(
          (item) => !values.some((value) => isDeepStrictEqual(value, this.toValue(document, item))),
        ),
      );
      operation.delete(hyphenatedCodeSamplesField);
    }
  }

  /**
   * Writes ReadMe's `x-readme`: `samples-languages`, the languages it shows, which is the field
   * Stainless names, and `code-samples`, the code of each, without which ReadMe shows its own request
   * samples instead (https://docs.readme.com/main/docs/openapi-extensions, retrieved 2026-12-26).
   */
  private addReadmeSamples(
    document: Document,
    operation: YAMLMap,
    samples: readonly ICodeSample[],
  ): void {
    const extension = this.resolveMapping(document, operation, readmeField);
    if (extension === null) {
      return;
    }
    const readmeNames = samples.map(({ language }) => resolveSampleLanguage(language).readmeName);
    const shownLanguages = this.resolveList(document, extension, readmeLanguagesField);
    const shownNames = shownLanguages?.items.map((item) => this.toValue(document, item)) ?? [];
    shownLanguages?.items.push(
      ...readmeNames
        .filter((readmeName) => !shownNames.includes(readmeName))
        .map((readmeName) => document.createNode(readmeName)),
    );
    this.addEntries(
      document,
      this.resolveList(document, extension, readmeSamplesField),
      'language',
      samples.map(({ language, source }) => ({
        language: resolveSampleLanguage(language).readmeName,
        code: source,
      })),
    );
  }

  /** Writes `x-stainless-snippets`: a mapping of language to code. */
  private addSnippets(
    document: Document,
    operation: YAMLMap,
    samples: readonly ICodeSample[],
  ): void {
    const snippets = this.resolveMapping(document, operation, snippetsField);
    const languages = new Set(
      snippets?.items.map(({ key }) => resolveSampleLanguage(toKeyText(key)).language),
    );
    for (const { language, source } of samples) {
      if (!languages.has(language)) {
        snippets?.items.push(document.createPair(language, source));
      }
    }
  }

  /** The languages a hand-written list covers, by the key each entry names its language under. */
  private listLanguages(list: YAMLSeq | null, languageKey: string): ReadonlySet<string> {
    return new Set(
      list?.items.flatMap((item) => {
        const name: unknown = isMap(item) ? item.get(languageKey) : undefined;
        return typeof name === 'string' ? [resolveSampleLanguage(name).language] : [];
      }),
    );
  }

  /** The list under a key, added empty when the key is absent; `null` when it holds something else. */
  private resolveList(document: Document, owner: YAMLMap, key: string): YAMLSeq | null {
    if (!owner.has(key)) {
      owner.items.push(document.createPair(key, []));
    }
    const list = owner.get(key, true);
    return isSeq(list) ? list : null;
  }

  /** The mapping under a key, added empty when the key is absent; `null` when it holds something else. */
  private resolveMapping(document: Document, owner: YAMLMap, key: string): YAMLMap | null {
    if (!owner.has(key)) {
      owner.items.push(document.createPair(key, {}));
    }
    const mapping = owner.get(key, true);
    return isMap(mapping) ? mapping : null;
  }

  private toValue(document: Document, node: unknown): unknown {
    return isNode(node) ? node.toJS(document) : node;
  }
}
