import type {
  IMethodModel,
  IOpenApiPublicationModel,
  IResourceModel,
  ISdkModel,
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
import type { CodeSampleProvider } from '../enums/code-sample-provider.enum.js';
import type { ICodeSampleSettings } from '../interfaces/i-code-sample-settings.js';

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
    const flags = new Map(
      (publication.codeSamples?.languages ?? []).map(({ language, isEnabled }) => [
        language === httpLanguageGroup ? language : resolveSampleLanguage(language).language,
        isEnabled,
      ]),
    );
    const isEnabled = (language: string): boolean =>
      flags.get(language) ??
      (!httpSampleLanguages.includes(language) || flags.get(httpLanguageGroup) === true);
    return {
      providers: this.listProviders(publication),
      languages: [...sdkJson.docs.languages, ...httpSampleLanguages].filter(
        (language) => this.toSnippetKey(language) in sdkJson.snippets && isEnabled(language),
      ),
      endpointsWithoutHttp: this.listEndpointsWithoutHttp(model),
    };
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
  private listEndpointsWithoutHttp(model: ISdkModel): ReadonlySet<string> {
    const withHttp = new Set<string>();
    const withoutHttp = new Set<string>();
    for (const { httpMethod, path, excludedTargets } of [
      ...model.client.methods,
      ...model.resources.flatMap((resource) => this.listMethods(resource)),
    ]) {
      const endpoints = excludedTargets.includes(httpLanguageGroup) ? withoutHttp : withHttp;
      endpoints.add(`${httpMethod} ${path}`);
    }
    return new Set([...withoutHttp].filter((endpoint) => !withHttp.has(endpoint)));
  }

  private listMethods(resource: IResourceModel): readonly IMethodModel[] {
    return [
      ...resource.methods,
      ...resource.subresources.flatMap((subresource) => this.listMethods(subresource)),
    ];
  }
}
