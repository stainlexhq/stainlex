import type { ISdkModel, ModelWireUseService } from '@stainlex/sdk-model';
import { type ISnippetParts, type ITargetWarning, ReadmeSectionKind } from '@stainlex/writer-kit';

import { goDocumentationHost } from '../constants/go-api-md-link.constant.js';
import {
  goReadmeExampleSections,
  goUsageSentence,
} from '../constants/go-readme-example.constant.js';
import {
  goSharedReadmeText,
  goTokenMiddlewareWarning,
} from '../constants/go-shared-readme-text.constant.js';
import { goV1ReadmeText } from '../constants/go-v1-readme-text.constant.js';
import { goV2ReadmeText } from '../constants/go-v2-readme-text.constant.js';
import { derivedModuleHost } from '../constants/go-target.constant.js';
import { isTokenScheme } from '../constants/go-written-scope.constant.js';
import { recordWholeBodyUse } from '../constants/go-whole-body-use.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoModuleIdentity } from '../interfaces/i-go-module-identity.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { GoReadmeExampleService } from './go-readme-example.service.js';
import type { ModulePathService } from './module-path.service.js';
import type { SurfaceSelectionService } from './surface-selection.service.js';

/** The README text of each surface, whose sections differ (`goV1ReadmeText`, `goV2ReadmeText`). */
const surfaceReadmeText: Readonly<
  Record<GoSurface, Readonly<Partial<Record<ReadmeSectionKind, readonly string[]>>>>
> = {
  [GoSurface.v1]: goV1ReadmeText,
  [GoSurface.v2]: goV2ReadmeText,
};

/** Wraps a block's lines in a `go` code fence. */
const fenceGo = (code: readonly string[]): string => ['```go', ...code, '```'].join('\n');

/**
 * Writes the Go README's sections (F34, F23), from the template the observed Go SDKs share: H
 * (hypeman-go `8dd4897`) on v2, K (knock-go `4b86a0d`) and O (OneBusAway `f279718`) on v1.
 *
 * @remarks
 * The plan is `GoLanguageProfile.readmeSectionPlan`; a section the surface has no feature for, the
 * request and response unions of v1, is `null`. Every text is the pinned one with the SDK's names
 * substituted. The code blocks that call one of the SDK's own methods are written from the
 * `readme.example_requests` slot each section reads (`GoReadmeExampleService`), as TypeScript's are;
 * a block with no such example is left out, with the Note `Unsupported/ReadmeBlockOmitted`. What no
 * pin lets the writer derive (UNCONFIRMED) is left out too:
 * - the `go get -u '<module>@v<version>'` pin, because the SDK model carries no version;
 * - H's Development section, which K and O lack and which names Stainless's preview branches.
 * The version in `This library requires Go <version>+` is the `go` directive of `go.mod`: H and O
 * agree with it for the default, K's `1.18` does not, and a configured `go_language_version` is
 * UNCONFIRMED against a README.
 */
export class GoReadmeService {
  /** The models each SDK model's calls are written with, once per model: every method's sample asks. */
  private readonly writtenModels = new WeakMap<ISdkModel, ISdkModel>();

  /**
   * @param modulePathService - resolves the module path, package name and `go` directive.
   * @param surfaceSelectionService - selects the surface the README is written for.
   * @param goReadmeExampleService - writes the code blocks that call an SDK method.
   * @param modelWireUseService - counts the bodies a v2 SDK holds whole as uses of their models.
   */
  constructor(
    private readonly modulePathService: ModulePathService,
    private readonly surfaceSelectionService: SurfaceSelectionService,
    private readonly goReadmeExampleService: GoReadmeExampleService,
    private readonly modelWireUseService: ModelWireUseService,
  ) {}

  /**
   * Writes one README section.
   *
   * @param kind - a kind of the profile's plan.
   * @param model - the SDK model.
   * @returns the section, or `null` when the surface has none.
   */
  renderSection(kind: ReadmeSectionKind, model: ISdkModel): string | null {
    const identity = this.modulePathService.requireModuleIdentity(model.goTarget);
    const surface = this.surfaceSelectionService.selectSurface(model.goTarget);
    const lines = surfaceReadmeText[surface][kind] ?? goSharedReadmeText[kind];
    const text =
      this.renderDynamicSection(kind, model, identity) ??
      (lines === undefined ? null : this.fillPlaceholders(lines.join('\n'), identity));
    return text === null ? null : this.insertBlocks(kind, text, model, identity);
  }

  /**
   * Writes a method's snippet (F36): the README's Usage program around its call
   * (`GoReadmeExampleService.renderSnippet`).
   *
   * @param parts - the method and the values `CodeSnippetService` resolved.
   * @returns the snippet, or the findings that say why the call cannot be written.
   */
  renderSnippet(parts: ISnippetParts): string | ITargetWarning[] {
    const { model } = parts;
    const identity = this.modulePathService.requireModuleIdentity(model.goTarget);
    return this.goReadmeExampleService.renderSnippet(parts, this.buildContext(model, identity));
  }

  /**
   * Builds the SDK context the README's calls are written in: no file header, as a README block has
   * none, and each model used by requests as the SDK writes it (`recordWholeBodyUse`).
   *
   * @param model - the SDK model.
   * @param identity - the module's package, path and `go` directive.
   */
  private buildContext(model: ISdkModel, identity: IGoModuleIdentity): IGoSdkContext {
    const namingContext = this.surfaceSelectionService.resolveNamingContext(model);
    const writtenModel =
      this.writtenModels.get(model) ??
      (namingContext.surface === GoSurface.v2
        ? recordWholeBodyUse(model, this.modelWireUseService)
        : model);
    this.writtenModels.set(model, writtenModel);
    return { model: writtenModel, ...identity, namingContext, header: '' };
  }

  /**
   * Puts a section's code blocks after the sentences that introduce them, each sentence reading as
   * the pinned README writes it before a block.
   *
   * @param kind - the section's kind.
   * @param text - the section's text without its blocks.
   * @param model - the SDK model.
   * @param identity - the module's package, path and `go` directive.
   * @returns the text; unchanged when the section holds no block or none can be written.
   */
  private insertBlocks(
    kind: ReadmeSectionKind,
    text: string,
    model: ISdkModel,
    identity: IGoModuleIdentity,
  ): string {
    const anchors = goReadmeExampleSections.find((section) => section.kind === kind)?.anchors ?? [];
    const context = this.buildContext(model, identity);
    return anchors.reduce((section, { line, lineBeforeBlock, block }) => {
      const code = this.goReadmeExampleService.renderBlock(block, context);
      return code === null
        ? section
        : section.replace(line, () => `${lineBeforeBlock}\n\n${fenceGo(code)}`);
    }, text);
  }

  /**
   * Writes a section whose text holds more than the module's names: the introduction, the
   * installation, the requirements, the usage, the middleware and the versioning, whose feedback link
   * names the repository.
   *
   * @param kind - a kind of the plan.
   * @param model - the SDK model.
   * @param identity - the module's package, path and `go` directive.
   * @returns the section, or `undefined` for a kind whose text is fixed.
   */
  private renderDynamicSection(
    kind: ReadmeSectionKind,
    model: ISdkModel,
    identity: IGoModuleIdentity,
  ): string | undefined {
    const { packageName, modulePath, goVersion } = identity;
    const dynamicSections: Readonly<Partial<Record<ReadmeSectionKind, () => string>>> = {
      [ReadmeSectionKind.introduction]: () => this.buildIntroduction(model, modulePath),
      [ReadmeSectionKind.installation]: () =>
        [
          '## Installation',
          '<!-- x-release-please-start-version -->',
          ['```go', 'import (', `\t"${modulePath}" // imported as ${packageName}`, ')', '```'].join(
            '\n',
          ),
          '<!-- x-release-please-end -->',
        ].join('\n\n'),
      [ReadmeSectionKind.requirements]: () =>
        `## Requirements\n\nThis library requires Go ${goVersion}+.`,
      [ReadmeSectionKind.usage]: () => `## Usage\n\n${goUsageSentence}`,
      [ReadmeSectionKind.middleware]: () => this.buildMiddleware(model, identity),
      [ReadmeSectionKind.versioning]: () => this.buildVersioning(identity),
    };
    return dynamicSections[kind]?.();
  }

  /**
   * Writes the title, the pkg.go.dev badge and the description (`K README.md:1-6@4b86a0d`).
   *
   * @param model - the SDK model: the client's name, `organization.docs` and `readme_title`.
   * @param modulePath - the module path the badge links to.
   * @returns the section. The REST API is a link to the docs when the config gives them. A
   *   `targets.go.readme_title` replaces `<Client> Go` in the heading and the first sentence, as
   *   Python's does (UNCONFIRMED for Go, F34).
   */
  private buildIntroduction(model: ISdkModel, modulePath: string): string {
    const { className } = model.client;
    const { docsUrl } = model;
    const restApi =
      docsUrl === null ? `${className} REST API` : `[${className} REST API](${docsUrl})`;
    const libraryName = model.readme.goTitle ?? `${className} Go`;
    return [
      `# ${libraryName} API Library`,
      `<a href="${goDocumentationHost}/${modulePath}"><img src="${goDocumentationHost}/badge/${modulePath}.svg" alt="Go Reference"></a>`,
      `The ${libraryName} library provides convenient access to the ${restApi}\nfrom applications written in Go.`,
    ].join('\n\n');
  }

  /**
   * Writes the Middleware section, with a warning when the API has client credentials.
   *
   * @param model - the SDK model, whose security schemes say whether the SDK fetches a token.
   * @param identity - the module's identity.
   * @returns the section.
   */
  private buildMiddleware(model: ISdkModel, identity: IGoModuleIdentity): string {
    const lines = goSharedReadmeText[ReadmeSectionKind.middleware] ?? [];
    const text = this.fillPlaceholders(lines.join('\n'), identity);
    return model.client.securitySchemes.some((scheme) => isTokenScheme(scheme))
      ? `${text}\n\n${goTokenMiddlewareWarning}`
      : text;
  }

  /**
   * Writes the semantic-versioning section, with the feedback paragraph only for a module hosted
   * where its issues are at `<module>/issues` (`K README.md:396@4b86a0d`).
   *
   * @param identity - the module's identity.
   * @returns the section.
   */
  private buildVersioning(identity: IGoModuleIdentity): string {
    const lines = goSharedReadmeText[ReadmeSectionKind.versioning] ?? [];
    const text = this.fillPlaceholders(lines.join('\n'), identity);
    return identity.modulePath.startsWith(`${derivedModuleHost}/`)
      ? `${text}\n\nWe are keen for your feedback; please open an [issue](https://www.${identity.modulePath}/issues) with questions, bugs, or suggestions.`
      : text;
  }

  /**
   * Substitutes the module's names for the placeholders of a template text.
   *
   * @param text - the text.
   * @param identity - the module's identity.
   * @returns the text with `{{package}}` and `{{importPath}}` replaced.
   */
  private fillPlaceholders(text: string, identity: IGoModuleIdentity): string {
    return text
      .replaceAll('{{package}}', identity.packageName)
      .replaceAll('{{importPath}}', identity.modulePath);
  }
}
