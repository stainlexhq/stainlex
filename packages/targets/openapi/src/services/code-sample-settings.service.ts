import {
  clientResourceName,
  type IMethodModel,
  type IOpenApiPublicationModel,
  type IResourceModel,
  type ISdkModel,
} from '@stainlex/sdk-model';
import {
  type ISdkJson,
  sdkJsonCurlSnippetKey,
  sdkJsonPowerShellSnippetKey,
  toSdkJsonSnippetKey,
} from '@stainlex/writer-kit';

import {
  httpLanguageGroup,
  httpSampleLanguages,
  resolveSampleLanguage,
} from '../constants/code-sample-language.constant.js';
import { codeSampleProvidersByName } from '../constants/code-sample-provider.constant.js';
import { openApiTarget } from '../constants/openapi-target.constant.js';
import type { CodeSampleProvider } from '../enums/code-sample-provider.enum.js';
import type { ICodeSampleSettings } from '../interfaces/i-code-sample-settings.js';
import type { ISampledMethod } from '../interfaces/i-sampled-method.js';

/**
 * Reads `openapi.code_samples` and `openapi.code_sample_languages`, with their defaults (F36).
 *
 * @remarks
 * Every configured SDK language is on and curl and PowerShell are off, unless `code_sample_languages`
 * says otherwise. Its `http` sets both raw-HTTP languages, and a key for one of them wins over it
 * (UNCONFIRMED: Stainless documents `http` only for `skip` and `only`).
 */
export class CodeSampleSettingsService {
  /**
   * Gives the spec fields the samples go to.
   *
   * @param publication - what the target publishes.
   * @returns each field once; none when the config names no provider stainlex knows.
   */
  listProviders({ codeSamples }: IOpenApiPublicationModel): CodeSampleProvider[] {
    const providers = (codeSamples?.providers ?? []).flatMap((name) => {
      const provider = codeSampleProvidersByName.get(name);
      return provider === undefined ? [] : [provider];
    });
    return [...new Set(providers)];
  }

  /**
   * Resolves the settings of one build.
   *
   * @param model - the SDK model, whose methods say where `http` is skipped.
   * @param publication - what the target publishes.
   * @param sdkJson - the build's SDKJSON, whose snippets say which languages there are.
   * @returns the settings.
   */
  resolveSettings(
    model: ISdkModel,
    publication: IOpenApiPublicationModel,
    sdkJson: ISdkJson,
  ): ICodeSampleSettings {
    const methods = this.listMethods(model);
    return {
      providers: this.listProviders(publication),
      languages: this.listEnabledLanguages(
        publication,
        [...sdkJson.docs.languages, ...httpSampleLanguages].filter(
          (language) => this.toSnippetKey(language) in sdkJson.snippets,
        ),
      ),
      endpointsWithoutHttp: this.listEndpointsWithoutHttp(methods),
      skippedMethodPaths: new Set(
        methods
          .filter(({ method }) => this.isMethodSkipped(method))
          .map(({ methodPath }) => methodPath),
      ),
    };
  }

  /**
   * Lists the languages the config's enabled targets have snippets in.
   *
   * @param model - the SDK model.
   * @returns the SDK languages, then curl and PowerShell.
   */
  listAvailableLanguages({ typescriptTarget, pythonTarget, goTarget }: ISdkModel): string[] {
    const targets = { typescript: typescriptTarget, python: pythonTarget, go: goTarget };
    return [
      ...Object.entries(targets)
        .filter(([, target]) => target !== null)
        .map(([language]) => language),
      ...httpSampleLanguages,
    ];
  }

  /**
   * Keeps the languages the config does not turn off.
   *
   * @param publication - what the target publishes.
   * @param languages - the languages there are snippets in.
   * @returns those that are on, in the same order.
   */
  listEnabledLanguages(
    { codeSamples }: IOpenApiPublicationModel,
    languages: readonly string[],
  ): string[] {
    const flags = new Map(
      (codeSamples?.languages ?? []).map(({ language, isEnabled }) => [
        language === httpLanguageGroup ? language : resolveSampleLanguage(language).language,
        isEnabled,
      ]),
    );
    return languages.filter(
      (language) =>
        flags.get(language) ??
        (!httpSampleLanguages.includes(language) || flags.get(httpLanguageGroup) === true),
    );
  }

  /**
   * Lists the methods SDKJSON has snippets of.
   *
   * @param model - the SDK model.
   * @returns the documented methods of the client, then of each documented resource, depth first.
   */
  listMethods(model: ISdkModel): readonly ISampledMethod[] {
    return [
      ...this.toSampledMethods(clientResourceName, model.client.methods),
      ...model.resources.flatMap((resource) => this.listResourceMethods(resource, [])),
    ];
  }

  /**
   * Tells whether a method's `skip` or `only`, or its resource's, leaves this target out (R72).
   *
   * @param method - the method.
   * @returns `true` when it gets no samples.
   */
  isMethodSkipped({ excludedTargets }: IMethodModel): boolean {
    return excludedTargets.includes(openApiTarget);
  }

  /**
   * Keeps the languages a method has samples in.
   *
   * @param method - the method.
   * @param languages - the languages that are on.
   * @returns those its `skip` or `only` does not leave out.
   */
  listMethodLanguages(
    { excludedTargets }: IMethodModel,
    languages: readonly string[],
  ): readonly string[] {
    return languages.filter(
      (language) =>
        !excludedTargets.includes(
          httpSampleLanguages.includes(language) ? httpLanguageGroup : language,
        ),
    );
  }

  /**
   * Gives the SDKJSON key of a sample language's snippets.
   *
   * @param language - the language.
   * @returns the key, such as `python.default` or `http.curl`.
   */
  toSnippetKey(language: string): string {
    switch (language) {
      case 'curl':
        return sdkJsonCurlSnippetKey;
      case 'powershell':
        return sdkJsonPowerShellSnippetKey;
      default:
        return toSdkJsonSnippetKey(language);
    }
  }

  /** The endpoints every one of whose methods skips `http`. */
  private listEndpointsWithoutHttp(methods: readonly ISampledMethod[]): ReadonlySet<string> {
    const withHttp = new Set<string>();
    const withoutHttp = new Set<string>();
    for (const {
      method: { httpMethod, path, excludedTargets },
    } of methods) {
      const endpoints = excludedTargets.includes(httpLanguageGroup) ? withoutHttp : withHttp;
      endpoints.add(`${httpMethod} ${path}`);
    }
    return new Set([...withoutHttp].filter((endpoint) => !withHttp.has(endpoint)));
  }

  private listResourceMethods(
    resource: IResourceModel,
    parentPath: readonly string[],
  ): readonly ISampledMethod[] {
    if (!resource.isDocumented) {
      return [];
    }
    const resourcePath = [...parentPath, resource.name];
    return [
      ...this.toSampledMethods(resourcePath.join('.'), resource.methods),
      ...resource.subresources.flatMap((subresource) =>
        this.listResourceMethods(subresource, resourcePath),
      ),
    ];
  }

  private toSampledMethods(
    resourcePath: string,
    methods: readonly IMethodModel[],
  ): readonly ISampledMethod[] {
    return methods
      .filter(({ isDocumented }) => isDocumented)
      .map((method) => ({ methodPath: `${resourcePath}.${method.name}`, method }));
  }
}
