import { isDeepStrictEqual } from 'node:util';

import { type IJsonObject } from '@stainlex/sdk-model';
import {
  type Document,
  isMap,
  isNode,
  isScalar,
  isSeq,
  type Node,
  YAMLMap,
  type YAMLSeq,
} from 'yaml';

import {
  codeSamplesField,
  hyphenatedCodeSamplesField,
  readmeField,
  readmeLanguagesExtension,
  readmeLanguagesField,
  readmeSamplesField,
  snippetsField,
} from '../constants/code-sample-fields.constant.js';
import { resolveSampleLanguage } from '../constants/code-sample-language.constant.js';
import { toKeyText } from '../constants/document-key.constant.js';
import { listEffectivePairs, mergeKeyText } from '../constants/merge-key.constant.js';
import { CodeSampleProvider } from '../enums/code-sample-provider.enum.js';
import type { ICodeSample } from '../interfaces/i-code-sample.js';

/**
 * Adds an operation's samples to the field a docs tool reads (F36).
 *
 * @remarks
 * What the user wrote in a field stays as it is and comes first, and a language it already covers
 * gets no generated sample, so none is listed twice. A field that does not have the shape the docs
 * tool documents is left alone, and one with no value counts as absent. What a merge key brings in
 * counts as written on the operation, whose own field would hide it.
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

  /**
   * Tells whether an operation can hold samples already, so that only such a one is read node by node.
   *
   * @param operation - the operation as plain data.
   * @returns `true` when it has a field a docs tool reads samples from, or a merge key.
   */
  hasSampleField(operation: IJsonObject): boolean {
    return [
      codeSamplesField,
      hyphenatedCodeSamplesField,
      readmeField,
      snippetsField,
      mergeKeyText,
    ].some((name) => Object.hasOwn(operation, name));
  }

  /**
   * Lists the samples an operation has in a docs tool's field before any is added.
   *
   * @param operation - the operation.
   * @param provider - whose field to read.
   * @returns the samples, or `null` when the field has a shape nothing can be added to.
   */
  listWrittenSamples(
    operation: YAMLMap,
    provider: CodeSampleProvider,
  ): readonly ICodeSample[] | null {
    switch (provider) {
      case CodeSampleProvider.xCodeSamples:
        return this.listWrittenCodeSamples(operation);
      case CodeSampleProvider.readme:
        return this.listWrittenReadmeSamples(operation);
      case CodeSampleProvider.stainless:
        return this.listWrittenSnippets(operation);
    }
  }

  private listWrittenCodeSamples(operation: YAMLMap): readonly ICodeSample[] | null {
    const list = this.findValue(operation, codeSamplesField);
    return list === undefined || isSeq(list)
      ? [list, this.findHyphenatedSamples(operation)].flatMap((samples) =>
          this.toSamples(samples, 'lang', 'source'),
        )
      : null;
  }

  private listWrittenReadmeSamples(operation: YAMLMap): readonly ICodeSample[] | null {
    const extension = this.findValue(operation, readmeField);
    if (extension !== undefined && !isMap(extension)) {
      return null;
    }
    const list =
      (extension && this.findValue(extension, readmeSamplesField)) ??
      this.findReadmeShapedSamples(operation);
    return list === null || isSeq(list) ? this.toSamples(list, 'language', 'code') : null;
  }

  private listWrittenSnippets(operation: YAMLMap): readonly ICodeSample[] | null {
    const snippets = this.findValue(operation, snippetsField) ?? new YAMLMap();
    return isMap(snippets)
      ? snippets.items.map(({ key, value }) => ({
          language: resolveSampleLanguage(toKeyText(key)).language,
          source: String(value),
        }))
      : null;
  }

  /** Reads a list's entries as samples: the language each names, and its code. */
  private toSamples(
    list: Node | null | undefined,
    languageKey: string,
    codeKey: string,
  ): ICodeSample[] {
    return (isSeq(list) ? list.items : []).flatMap((item) => {
      const name: unknown = isMap(item) ? item.get(languageKey) : undefined;
      const code: unknown = isMap(item) ? item.get(codeKey) : undefined;
      return typeof name === 'string'
        ? [{ language: resolveSampleLanguage(name).language, source: String(code) }]
        : [];
    });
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
    const samples = this.findHyphenatedSamples(operation);
    if (samples === null) {
      return;
    }
    const pair = operation.items.find(({ key }) => toKeyText(key) === hyphenatedCodeSamplesField);
    if (this.findValue(operation, codeSamplesField) === undefined) {
      operation.delete(codeSamplesField);
      if (pair === undefined) {
        operation.set(codeSamplesField, samples.clone());
      } else {
        pair.key = document.createNode(codeSamplesField);
      }
      return;
    }
    const written = this.resolveList(document, operation, codeSamplesField);
    if (written !== null) {
      const values = written.items.map((item) => this.toValue(document, item));
      written.items.push(
        ...samples.items.filter(
          (item) => !values.some((value) => isDeepStrictEqual(value, this.toValue(document, item))),
        ),
      );
      operation.delete(hyphenatedCodeSamplesField);
    }
  }

  /** An operation's `x-code-samples`, when every entry has the shape of an `x-codeSamples` one. */
  private findHyphenatedSamples(operation: YAMLMap): YAMLSeq | null {
    const samples = this.findValue(operation, hyphenatedCodeSamplesField);
    return isSeq(samples) && samples.items.every((sample) => isMap(sample) && sample.has('source'))
      ? samples
      : null;
  }

  /**
   * Writes ReadMe's `x-readme`: `samples-languages`, the languages it shows, which is the field
   * Stainless names, and `code-samples`, the code of each, without which ReadMe shows its own request
   * samples instead (https://docs.readme.com/main/docs/openapi-extensions, retrieved 2026-12-26).
   *
   * @remarks
   * Each of the two hides what ReadMe would otherwise read elsewhere, so a new one starts from that:
   * the operation's `x-code-samples`, and the languages the operation or the root names.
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
    const writtenSamples = this.findReadmeSamples(operation, extension);
    const writtenNames = this.listNames(writtenSamples, 'language');
    const shownLanguages = this.resolveList(
      document,
      extension,
      readmeLanguagesField,
      this.findReadmeLanguages(document, operation) ?? document.createNode([...writtenNames]),
    );
    const shownNames = shownLanguages?.items.map((item) => this.toValue(document, item)) ?? [];
    const addedNames = samples.map(
      ({ language }) =>
        writtenNames.find((name) => resolveSampleLanguage(name).language === language) ??
        resolveSampleLanguage(language).readmeName,
    );
    shownLanguages?.items.push(
      ...addedNames
        .filter((name) => !shownNames.includes(name))
        .map((name) => document.createNode(name)),
    );
    this.addEntries(
      document,
      this.resolveList(document, extension, readmeSamplesField, writtenSamples),
      'language',
      samples.map(({ language, source }) => ({
        language: resolveSampleLanguage(language).readmeName,
        code: source,
      })),
    );
  }

  /**
   * The samples ReadMe shows for an operation today: those of its `x-readme`, else the entries of its
   * `x-code-samples` that are in ReadMe's shape.
   */
  private findReadmeSamples(operation: YAMLMap, extension: YAMLMap): YAMLSeq | null {
    const ownSamples = this.findValue(extension, readmeSamplesField);
    if (ownSamples === undefined) {
      return this.findReadmeShapedSamples(operation);
    }
    return isSeq(ownSamples) ? ownSamples : null;
  }

  /** The entries of an operation's `x-code-samples` that are in ReadMe's shape. */
  private findReadmeShapedSamples(operation: YAMLMap): YAMLSeq | null {
    const samples = this.findValue(operation, hyphenatedCodeSamplesField);
    if (!isSeq(samples)) {
      return null;
    }
    const readmeSamples = samples.clone() as YAMLSeq;
    readmeSamples.items = readmeSamples.items.filter((item) => isMap(item) && item.has('code'));
    return readmeSamples;
  }

  /**
   * The languages ReadMe shows for an operation whose `x-readme` names none, or `null` when nothing
   * names any.
   */
  private findReadmeLanguages(document: Document, operation: YAMLMap): YAMLSeq | null {
    const root = isMap(document.contents) ? document.contents : operation;
    const rootExtension = this.findValue(root, readmeField);
    const lists = [
      this.findValue(operation, readmeLanguagesExtension),
      isMap(rootExtension) ? this.findValue(rootExtension, readmeLanguagesField) : undefined,
      this.findValue(root, readmeLanguagesExtension),
    ];
    return lists.find((list) => isSeq(list)) ?? null;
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
      this.listNames(list, languageKey).map((name) => resolveSampleLanguage(name).language),
    );
  }

  /** The language names of a hand-written list, as written, each once. */
  private listNames(list: YAMLSeq | null, languageKey: string): readonly string[] {
    const names = list?.items.flatMap((item) => {
      const name: unknown = isMap(item) ? item.get(languageKey) : undefined;
      return typeof name === 'string' ? [name] : [];
    });
    return [...new Set(names)];
  }

  /**
   * The list under a key, or `null` when the key holds something else. When the mapping has none of
   * its own, it gets a copy of the one it merges in, else of `initialList`, else an empty one.
   */
  private resolveList(
    document: Document,
    owner: YAMLMap,
    key: string,
    initialList: YAMLSeq | null = null,
  ): YAMLSeq | null {
    const written = this.findValue(owner, key) ?? initialList ?? document.createNode([]);
    return isSeq(written) ? this.adoptValue(owner, key, written) : null;
  }

  /** The mapping under a key, as {@link resolveList} gives a list. */
  private resolveMapping(document: Document, owner: YAMLMap, key: string): YAMLMap | null {
    const written = this.findValue(owner, key) ?? document.createNode({});
    return isMap(written) ? this.adoptValue(owner, key, written) : null;
  }

  /** Gives the value itself when it is the mapping's own, else a copy that is made its own. */
  private adoptValue<TValue extends YAMLMap | YAMLSeq>(
    owner: YAMLMap,
    key: string,
    value: TValue,
  ): TValue {
    const ownValue: unknown = owner.get(key, true);
    if (ownValue === value) {
      return value;
    }
    const copy = value.clone() as TValue;
    owner.set(key, copy);
    return copy;
  }

  /** What a YAML reader that merges finds under a key; `undefined` for no value. */
  private findValue(owner: YAMLMap, key: string): Node | undefined {
    const value = listEffectivePairs(owner).find((pair) => toKeyText(pair.key) === key)?.value;
    return isNode(value) && !(isScalar(value) && value.value === null) ? value : undefined;
  }

  private toValue(document: Document, node: unknown): unknown {
    return isNode(node) ? node.toJS(document) : node;
  }
}
