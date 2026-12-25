import type { ISdkJson, ISdkJsonResource } from '@stainlex/writer-kit';
import { type Document, isMap, type Pair } from 'yaml';

import { httpSampleLanguages } from '../constants/code-sample-language.constant.js';
import { toKeyText } from '../constants/document-key.constant.js';
import type { CodeSampleProvider } from '../enums/code-sample-provider.enum.js';
import type { ICodeSample } from '../interfaces/i-code-sample.js';
import type { ICodeSampleSettings } from '../interfaces/i-code-sample-settings.js';
import type { ICodeSampleSource } from '../interfaces/i-code-sample-source.js';
import type { CodeSampleFieldService } from './code-sample-field.service.js';
import type { CodeSampleSettingsService } from './code-sample-settings.service.js';

/**
 * Writes the SDK code samples into a spec: one per language on every operation the SDK has a method
 * for, and none on any other (F36, M20 task 1557).
 *
 * @remarks
 * - A sample is the SDKJSON snippet of the operation's method, as it is: generated with placeholder
 *   credentials, or the user's own `x-stainless-snippets` text.
 * - An operation several methods call gets, for each language, the snippet of the first method that
 *   has one, in SDKJSON's order.
 * - The operations are indexed once, so the work grows with their number.
 */
export class CodeSampleService {
  /**
   * @param codeSampleSettingsService - says which SDKJSON key holds a language's snippets.
   * @param codeSampleFieldService - writes the samples into an operation's field.
   */
  constructor(
    private readonly codeSampleSettingsService: CodeSampleSettingsService,
    private readonly codeSampleFieldService: CodeSampleFieldService,
  ) {}

  /**
   * Adds the samples to every configured operation of a spec.
   *
   * @param document - the spec; changed in place.
   * @param source - the snippets, and which of them to write where.
   */
  decorate(document: Document, { sdkJson, settings }: ICodeSampleSource): void {
    const samplesByEndpoint = this.indexSamples(sdkJson, settings);
    const paths = document.get('paths', true);
    for (const { key: path, value: pathItem } of isMap(paths) ? paths.items : []) {
      for (const { key: httpMethod, value: operation } of this.listOperations(document, pathItem)) {
        const samples = samplesByEndpoint.get(`${toKeyText(httpMethod)} ${toKeyText(path)}`) ?? [];
        this.addSamples(document, operation, settings.providers, samples);
      }
    }
  }

  private addSamples(
    document: Document,
    operation: unknown,
    providers: readonly CodeSampleProvider[],
    samples: readonly ICodeSample[],
  ): void {
    if (!isMap(operation) || samples.length === 0) {
      return;
    }
    for (const provider of providers) {
      this.codeSampleFieldService.addSamples(document, operation, provider, samples);
    }
  }

  /** Lists each configured endpoint's samples, in the settings' language order. */
  private indexSamples(
    sdkJson: ISdkJson,
    settings: ICodeSampleSettings,
  ): ReadonlyMap<string, readonly ICodeSample[]> {
    const methodPathsByEndpoint = new Map<string, string[]>();
    for (const resource of Object.values(sdkJson.resources)) {
      this.addMethodPaths(resource, methodPathsByEndpoint);
    }
    return new Map(
      [...methodPathsByEndpoint].map(([endpoint, methodPaths]) => {
        const languages = settings.languages.filter(
          (language) =>
            !httpSampleLanguages.includes(language) || !settings.endpointsWithoutHttp.has(endpoint),
        );
        return [
          endpoint,
          languages.flatMap((language) => this.findSample(sdkJson, language, methodPaths)),
        ];
      }),
    );
  }

  private addMethodPaths(
    resource: ISdkJsonResource,
    methodPathsByEndpoint: Map<string, string[]>,
  ): void {
    for (const { endpoint, stainlessPath } of Object.values(resource.methods)) {
      const methodPaths = methodPathsByEndpoint.get(endpoint);
      if (methodPaths === undefined) {
        methodPathsByEndpoint.set(endpoint, [stainlessPath]);
      } else {
        methodPaths.push(stainlessPath);
      }
    }
    for (const subresource of Object.values(resource.subresources)) {
      this.addMethodPaths(subresource, methodPathsByEndpoint);
    }
  }

  /** The snippet of the first method that has one in a language, as a list of none or one. */
  private findSample(
    sdkJson: ISdkJson,
    language: string,
    methodPaths: readonly string[],
  ): ICodeSample[] {
    const snippets = sdkJson.snippets[this.codeSampleSettingsService.toSnippetKey(language)];
    const methodPath = methodPaths.find((path) => snippets?.[path] !== undefined);
    const source = methodPath === undefined ? undefined : snippets?.[methodPath]?.default.content;
    return source === undefined ? [] : [{ language, source }];
  }

  /** The entries of the mapping that holds a path's operations: its own, or the one its `$ref` names. */
  private listOperations(document: Document, pathItem: unknown): readonly Pair[] {
    if (!isMap(pathItem)) {
      return [];
    }
    const reference = pathItem.get('$ref');
    if (typeof reference !== 'string' || !reference.startsWith('#/')) {
      return pathItem.items;
    }
    const segments = reference
      .slice(2)
      .split('/')
      .map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'));
    const target = document.getIn(segments, true);
    return isMap(target) ? target.items : [];
  }
}
