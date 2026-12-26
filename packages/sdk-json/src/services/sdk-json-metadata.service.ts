import {
  type ISdkModel,
  type ISecuritySchemeModel,
  ParameterLocation,
  SecuritySchemeKind,
} from '@stainlex/sdk-model';
import {
  type ISdkJsonLanguageMetadata,
  type ISdkJsonSecurityScheme,
  SdkJsonSecuritySchemeType,
} from '@stainlex/writer-kit';

import { toSdkJsonTitle } from '../constants/sdk-json-title.constant.js';
import type { ISdkJsonSnippetSource } from '../interfaces/i-sdk-json-snippet-source.js';

/**
 * The version SDKJSON gives a package: appendix 2 §B's default (the chamelaion docs pipeline comments
 * the same), as the SDK model carries no release manifest's version.
 */
const defaultPackageVersion = '0.0.1';

/**
 * Builds SDKJSON's name, `security_schemes` and `metadata` (F11, F34, F45, D172; appendix 2 §B).
 *
 * @remarks
 * - **name.** `organization.name`, else the client class's name.
 * - **security_schemes.** One per client scheme, in model order; an API key is `query` when sent in
 *   the query, else `header` (UNCONFIRMED: Stainless's mapping).
 * - **metadata.** Per language: the target's package name, the version {@link defaultPackageVersion},
 *   the install command the target's README writes (`npm install`, `pip install`, `go get`), and the
 *   GitHub URL of the production repository the config names, as the Python target's `pyproject.toml`
 *   writes it. A target stainlex has no install form for gets `''`. The error classes are the profile's.
 */
export class SdkJsonMetadataService {
  /**
   * Gives the project's name.
   *
   * @param model - the SDK model.
   * @returns `organization.name`, else the client class's name.
   */
  resolveName(model: ISdkModel): string {
    return model.organizationName === '' ? model.client.className : model.organizationName;
  }

  /**
   * Builds the security schemes.
   *
   * @param model - the SDK model.
   * @returns one per client scheme, in model order.
   */
  buildSecuritySchemes(model: ISdkModel): ISdkJsonSecurityScheme[] {
    return model.client.securitySchemes.map((scheme) => ({
      type: this.toSchemeType(scheme),
      name: scheme.name,
      title: toSdkJsonTitle(scheme.name),
      header: scheme.apiKeyName,
      example: null,
    }));
  }

  /**
   * Builds each language's package metadata.
   *
   * @param model - the SDK model.
   * @param sources - the configured targets' snippet sources, in config order.
   * @returns the metadata keyed by snippet language, in source order.
   */
  buildMetadata(
    model: ISdkModel,
    sources: readonly ISdkJsonSnippetSource[],
  ): Record<string, ISdkJsonLanguageMetadata> {
    const metadata: Record<string, ISdkJsonLanguageMetadata> = {};
    for (const { language, languageProfile } of sources) {
      const { target } = languageProfile;
      const packageName =
        model.targetPackages.find((entry) => entry.target === target)?.packageName ??
        model.client.className;
      const repository = this.findRepositorySlug(model, target);
      metadata[language] = {
        repo_url: repository === null ? null : `https://github.com/${repository}`,
        code_url: null,
        package_title: packageName,
        version: defaultPackageVersion,
        install: this.toInstallCommand(model, target, packageName),
        errorClassNames: languageProfile.errorClassNames ?? {},
      };
    }
    return metadata;
  }

  /** Maps a scheme's kind onto SDKJSON's type. */
  private toSchemeType(scheme: ISecuritySchemeModel): SdkJsonSecuritySchemeType {
    switch (scheme.kind) {
      case SecuritySchemeKind.bearer:
        return SdkJsonSecuritySchemeType.bearer;
      case SecuritySchemeKind.basic:
        return SdkJsonSecuritySchemeType.basic;
      case SecuritySchemeKind.digest:
        return SdkJsonSecuritySchemeType.digest;
      case SecuritySchemeKind.oauth2:
        return SdkJsonSecuritySchemeType.oauth2;
      case SecuritySchemeKind.apiKey:
        return scheme.apiKeyLocation === ParameterLocation.query
          ? SdkJsonSecuritySchemeType.query
          : SdkJsonSecuritySchemeType.header;
    }
  }

  /** Gives the `org/repo` of the production repository a target's config names, or `null`. */
  private findRepositorySlug(model: ISdkModel, target: string): string | null {
    if (target === 'python') {
      return model.pythonTarget?.repositorySlug ?? null;
    }
    if (target === 'go') {
      return model.goTarget?.repositorySlug ?? null;
    }
    return null;
  }

  /**
   * Writes the command that installs a target's package, as its README's installation section does
   * (`readme-section.service.ts`, `python-readme-intro-section.service.ts`, `go-readme.service.ts`).
   */
  private toInstallCommand(model: ISdkModel, target: string, packageName: string): string {
    if (target === 'typescript') {
      return `npm install ${packageName}`;
    }
    if (target === 'python') {
      return `pip install ${model.pythonTarget?.projectName ?? packageName}`;
    }
    if (target === 'go') {
      return `go get ${model.goTarget?.modulePath ?? packageName}`;
    }
    return '';
  }
}
