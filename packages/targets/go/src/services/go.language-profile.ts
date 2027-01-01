import {
  type ICasingModel,
  type IMethodModel,
  type IMethodStreamingModel,
  type IModelDefinition,
  type IParameterModel,
  type ISdkModel,
  type IWebhookUnwrapMethodModel,
  defaultInitialisms,
  ResponseKind,
} from '@stainlex/sdk-model';
import {
  ArtefactKind,
  type IApiMdMethodOwner,
  type IArtefactSupport,
  type ILanguageProfile,
  type ISdkJsonDeclarationWriter,
  type IRenderedArgument,
  type ISnippetParts,
  type ITargetWarning,
  type IWrittenResource,
  ReadmeSectionKind,
  UnwritableSdkModelException,
} from '@stainlex/writer-kit';

import { renderGoContributingGuide } from '../constants/go-contributing.constant.js';
import { isStreamOnly } from '../constants/go-streaming.constant.js';
import { goTarget } from '../constants/go-target.constant.js';
import { isGoPackageNameUsable } from '../constants/go-taken-package-names.constant.js';
import { goTakenModelNames } from '../constants/go-taken-model-names.constant.js';
import { isGoOptionNameTaken } from '../constants/go-taken-option-names.constant.js';
import {
  goShapeOwner,
  isWrittenModel,
  listWrittenMethods,
  listWrittenResources,
} from '../constants/go-written-scope.constant.js';
import { toGoStringLiteral } from '../constants/go-string-literal.constant.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';
import type { IGoLanguageProfileParts } from '../interfaces/i-go-language-profile-parts.js';
import type { IGoNamingContext } from '../interfaces/i-go-naming-context.js';
import type { GoNamingService } from './go-naming.service.js';
import type { SurfaceSelectionService } from './surface-selection.service.js';

/** A field name a Go composite literal writes unquoted. */
const goIdentifierPattern = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** The response kinds read as a stream: server-sent events and JSON Lines. */
const streamedResponseKinds: ReadonlySet<ResponseKind> = new Set([
  ResponseKind.sse,
  ResponseKind.jsonl,
]);

/**
 * The Go target's language profile: every answer is the one the Go writer gives, so a README or
 * `api.md` line never names a member the SDK lacks.
 *
 * @remarks
 * What the skeleton refuses (pagination, webhooks, WebSockets, v1 streaming, models outside a written
 * top-level resource) it never writes, so the profile lists none of them; a member that names one
 * throws `UnwritableSdkModelException`, which only a missed refusal could reach. The members that
 * render a call for the shared README sections refuse; the README's code blocks and each method's
 * snippet are written by `GoReadmeService` and `GoReadmeExampleService` instead (F34, F36).
 */
export class GoLanguageProfile implements ILanguageProfile {
  readonly target = goTarget;

  /** {@inheritDoc ILanguageProfile.errorClassNames} The module's one error type, whatever the status. */
  readonly errorClassNames: Readonly<Record<string, string>> = { default: 'Error' };

  /** {@inheritDoc ILanguageProfile.snippetLanguage} */
  readonly snippetLanguage = goTarget;

  /** {@inheritDoc ILanguageProfile.hasOwnSnippetCall} Go: the module's names and the surface's forms. */
  readonly hasOwnSnippetCall = true;

  readonly clientMethodsFilePath = 'client.go';

  /**
   * The licence and `.stats.yml`, whose text does not depend on the language, and the README and
   * `api.md`, which this profile writes (task 467), the breaking-change workflow and its script (F41), and
   * `scripts/mock-spec.json`, which `go test` runs against in `build` (task 1351); every other artefact raises its
   * `Unsupported/BehaviourNotWritten` Warning, owned by F23's M5 lane (ruling ON-25).
   */
  readonly artefactSupport: IArtefactSupport = {
    writtenArtefacts: [
      ArtefactKind.organisationFiles,
      ArtefactKind.license,
      ArtefactKind.readme,
      ArtefactKind.apiMd,
      ArtefactKind.stats,
      ArtefactKind.breakingChangeWorkflow,
      ArtefactKind.mockSpec,
    ],
    owner: goShapeOwner,
  };

  /** {@inheritDoc ILanguageProfile.codeFenceLanguage} */
  readonly codeFenceLanguage = 'go';

  /**
   * {@inheritDoc ILanguageProfile.hasApiMdTitle}
   * Go: none, `api.md` starts at its first group (`K api.md:1@4b86a0d`, `H api.md:1@8dd4897`,
   * `O api.md:1@f279718`, `A api.md:1@80df704`).
   */
  readonly hasApiMdTitle = false;

  /** {@inheritDoc ILanguageProfile.apiMdTypesLabel} Go: `renderApiMdTypes` writes `Params Types:` and `Response Types:` itself. */
  readonly apiMdTypesLabel = null;

  /** {@inheritDoc ILanguageProfile.listsModelOnlyGroupsInResourceOrder} Go lists no models-only group. */
  readonly listsModelOnlyGroupsInResourceOrder = false;

  /** {@inheritDoc ILanguageProfile.apiMdSharedGroupHeading} Go keeps its own `$shared` heading; no override. */
  readonly apiMdSharedGroupHeading = null;

  /** {@inheritDoc ILanguageProfile.nullLiteral} Go has none: the surface picks `param.Null` or a zero value. */
  readonly nullLiteral = 'nil';

  /**
   * The sections of the Go README, in the order of the template H, K and O share
   * (`K README.md:1-399@4b86a0d`, `H README.md:1-517@8dd4897`): the unions are v2's alone
   * (`H README.md:128,219@8dd4897`), so `renderReadmeSection` leaves them out on v1. The Contributing
   * section ends the README, linking the `CONTRIBUTING.md` the target writes (task 1340).
   */
  readonly readmeSectionPlan: readonly ReadmeSectionKind[] = [
    ReadmeSectionKind.introduction,
    ReadmeSectionKind.attribution,
    ReadmeSectionKind.installation,
    ReadmeSectionKind.requirements,
    ReadmeSectionKind.usage,
    ReadmeSectionKind.requestFields,
    ReadmeSectionKind.requestUnions,
    ReadmeSectionKind.responseObjects,
    ReadmeSectionKind.responseUnions,
    ReadmeSectionKind.requestOptions,
    ReadmeSectionKind.pagination,
    ReadmeSectionKind.errors,
    ReadmeSectionKind.timeouts,
    ReadmeSectionKind.fileUploads,
    ReadmeSectionKind.retries,
    ReadmeSectionKind.rawResponses,
    ReadmeSectionKind.undocumentedRequests,
    ReadmeSectionKind.middleware,
    ReadmeSectionKind.versioning,
    ReadmeSectionKind.contributing,
  ];

  /**
   * @param goNamingService - names everything as the writer does.
   * @param surfaceSelectionService - selects the surface names are written for, as the writer does.
   * @param goReadmeService - writes the README's sections.
   * @param goApiMdService - writes `api.md`'s types and method entries.
   */
  constructor(
    private readonly goNamingService: GoNamingService,
    private readonly surfaceSelectionService: SurfaceSelectionService,
    private readonly parts: IGoLanguageProfileParts,
  ) {}

  /** {@inheritDoc ILanguageProfile.declarationWriter} */
  get declarationWriter(): ISdkJsonDeclarationWriter {
    return this.parts.declarationWriter;
  }

  /**
   * Resolves the naming context of a profile call that is given only a casing, not the model: the
   * casing and the surface a Go target with no surface option selects, v1. `init` and the README's
   * option names reach it, and the surfaces differ there in their initialisms only. A call with the model
   * resolves its own surface (`listWrittenResources`).
   */
  private toNamingContext(casing: ICasingModel): IGoNamingContext {
    return { casing, surface: this.surfaceSelectionService.selectSurface(null) };
  }

  /**
   * {@inheritDoc ILanguageProfile.isClientOptionNameFree}
   *
   * @remarks
   * Go: an option is written as `With<Option>` in `option/` and as the field `<Option>` of
   * `RequestConfig`, so its PascalCase name (with the default casing) must not be one of the
   * runtime's own option functions or `RequestConfig` members (`isGoOptionNameTaken`). The skeleton writes no scheme helper,
   * so the scheme names take nothing.
   */
  isClientOptionNameFree(optionName: string): boolean {
    const casing: ICasingModel = { initialisms: defaultInitialisms, overrides: [] };
    const fieldName = this.goNamingService.toExportedName(optionName, this.toNamingContext(casing));
    return !isGoOptionNameTaken(fieldName);
  }

  /**
   * {@inheritDoc ILanguageProfile.isClientNameWritable}
   *
   * @remarks
   * Go: always, as the client is `Client` whatever the organization.
   */
  isClientNameWritable(): boolean {
    return true;
  }

  /** {@inheritDoc ILanguageProfile.isPackageNameWritable} */
  isPackageNameWritable(packageName: string): boolean {
    return isGoPackageNameUsable(packageName);
  }

  /** {@inheritDoc ILanguageProfile.isModelNameFree} */
  isModelNameFree(className: string): boolean {
    return !goTakenModelNames.includes(className);
  }

  /** {@inheritDoc ILanguageProfile.toMemberName} */
  toMemberName(name: string, casing: ICasingModel): string {
    return this.goNamingService.toMethodName(name, this.toNamingContext(casing));
  }

  /** {@inheritDoc ILanguageProfile.toArgumentName} */
  toArgumentName(name: string, casing: ICasingModel): string {
    return this.goNamingService.toLocalName(name, this.toNamingContext(casing));
  }

  /** {@inheritDoc ILanguageProfile.toClientOptionName} */
  toClientOptionName(name: string, casing: ICasingModel): string {
    return `With${this.goNamingService.toExportedName(name, this.toNamingContext(casing))}`;
  }

  /** {@inheritDoc ILanguageProfile.toPropertyKey} */
  toPropertyKey(name: string): string {
    return goIdentifierPattern.test(name) ? name : toGoStringLiteral(name);
  }

  /** {@inheritDoc ILanguageProfile.toTypeName} */
  toTypeName(name: string, casing: ICasingModel): string {
    return this.goNamingService.toExportedName(name, this.toNamingContext(casing));
  }

  /** {@inheritDoc ILanguageProfile.toTitleWords} */
  toTitleWords(name: string, casing: ICasingModel): string {
    return this.goNamingService.toTitleWords(name, this.toNamingContext(casing));
  }

  /** {@inheritDoc ILanguageProfile.toPageAliasName} */
  toPageAliasName(itemName: string): string {
    throw new UnwritableSdkModelException(goTarget, `a page of ${itemName}`, 'pagination');
  }

  /** {@inheritDoc ILanguageProfile.toWebhookEventTypeName} */
  toWebhookEventTypeName(resourceClassName: string, method: IWebhookUnwrapMethodModel): string {
    throw new UnwritableSdkModelException(
      goTarget,
      `webhook method ${resourceClassName}.${method.name}`,
      'webhook unwrapping',
    );
  }

  /** {@inheritDoc ILanguageProfile.toScalarLiteral} */
  toScalarLiteral(value: string | number | boolean): string {
    return typeof value === 'string' ? toGoStringLiteral(value) : String(value);
  }

  /**
   * {@inheritDoc ILanguageProfile.findWrittenStreaming}
   *
   * @remarks
   * Go: the method's stream, which the writer writes on v2 (task 456); a stream it refuses, on v1
   * or by shape, keeps the SDK from being written at all.
   */
  findWrittenStreaming(method: IMethodModel): IMethodStreamingModel | null {
    return method.streaming;
  }

  /**
   * {@inheritDoc ILanguageProfile.listWrittenResources}
   *
   * @remarks
   * Go: a resource whose written methods are all stream-only, with no model of its own, has nothing
   * to list in `api.md` (`listWrittenMethods`), so it is left out rather than written as a bare
   * heading; its sub-resources keep theirs.
   */
  listWrittenResources(model: ISdkModel): IWrittenResource[] {
    const namingContext = this.surfaceSelectionService.resolveNamingContext(model);
    return listWrittenResources(model.resources)
      .filter((resource) => !this.isStreamOnlyWithoutModels(resource, model))
      .map((resource) => ({
        resource,
        names: resource.resourcePath,
        className: this.goNamingService.toServiceName(resource.resourcePath, namingContext),
        propertyPath: resource.resourcePath.map((name) =>
          this.goNamingService.toExportedName(name, namingContext),
        ),
        filePath: this.goNamingService.goFileNameService.toSourceFilePath(resource.resourcePath, {
          model,
          namingContext,
        }),
      }));
  }

  /**
   * Whether a resource has methods, all of them written only as streams, and no model: nothing of it
   * is listed in `api.md`.
   *
   * @param resource - a written resource.
   * @param model - the SDK model.
   * @returns whether its `api.md` group would be a bare heading.
   */
  private isStreamOnlyWithoutModels(resource: IGoWrittenResource, model: ISdkModel): boolean {
    const written = listWrittenMethods(resource.methods);
    return (
      written.length > 0 &&
      written.every((method) => isStreamOnly(method)) &&
      this.listWrittenModels(resource.resourcePath, model).length === 0
    );
  }

  /**
   * {@inheritDoc ILanguageProfile.listWrittenMethods}
   *
   * @remarks
   * Go: a stream-only method is written as its `<Method>Streaming` twin alone, whose `api.md` entry
   * no pin shows (H's `Logs` is a method that also reads whole, `H api.md:76@8dd4897`), so it is not
   * listed (UNCONFIRMED).
   */
  listWrittenMethods(methods: readonly IMethodModel[]): IMethodModel[] {
    return listWrittenMethods(methods).filter((method) => !isStreamOnly(method));
  }

  /**
   * {@inheritDoc ILanguageProfile.listCallParameters}
   *
   * @remarks
   * Go: the SDK model's own, those excluded from Go left out. The Go README and snippets write their
   * own calls, whose names `GoTestCallService` gives.
   */
  listCallParameters(method: IMethodModel): IParameterModel[] {
    return method.parameters.filter(({ excludedTargets }) => !excludedTargets.includes(goTarget));
  }

  /** {@inheritDoc ILanguageProfile.listWrittenWebhookMethods} */
  listWrittenWebhookMethods(): IWebhookUnwrapMethodModel[] {
    return [];
  }

  /**
   * {@inheritDoc ILanguageProfile.applyNamingOverrides}
   *
   * @remarks
   * Go: the model as Go writes it, which the writer reads too: each model under the name Go keeps
   * (`GoNamingService.toModelWithDeclaredClassNames`), and without the declared models Go does not write
   * (`isWrittenModel`, D113). The Go writer refuses a naming override on a model instead of
   * honouring it.
   */
  applyNamingOverrides(model: ISdkModel): ISdkModel {
    const named = this.goNamingService.toModelWithDeclaredClassNames(model);
    return { ...named, models: named.models.filter(isWrittenModel) };
  }

  /** {@inheritDoc ILanguageProfile.listWrittenModels} */
  listWrittenModels(resourcePath: readonly string[], model: ISdkModel): IModelDefinition[] {
    return model.models.filter(
      (definition) =>
        !definition.excludedTargets.includes(goTarget) &&
        isWrittenModel(definition) &&
        definition.resourcePath.join('.') === resourcePath.join('.'),
    );
  }

  /** {@inheritDoc ILanguageProfile.listModelOnlyResourcePaths} */
  listModelOnlyResourcePaths(): Array<readonly string[]> {
    return [];
  }

  /** {@inheritDoc ILanguageProfile.toModelOnlyFilePath} */
  toModelOnlyFilePath(resourcePath: readonly string[]): string {
    throw new UnwritableSdkModelException(
      goTarget,
      `the models of ${resourcePath.join('.')}`,
      'models outside a written top-level resource',
    );
  }

  /** {@inheritDoc ILanguageProfile.isStreamedResponseKind} */
  isStreamedResponseKind(responseKind: ResponseKind): boolean {
    return streamedResponseKinds.has(responseKind);
  }

  /** {@inheritDoc ILanguageProfile.findResponseBodyTypeName} */
  findResponseBodyTypeName(): string | null {
    return null;
  }

  /**
   * {@inheritDoc ILanguageProfile.renderClientConstruction}
   *
   * @remarks
   * Refused: the Go form needs the module's import alias and the surface's option constructors, which
   * the port does not give; the Go README and snippets write their own (`GoReadmeExampleService`).
   */
  renderClientConstruction(variableName: string, clientClassName: string): string {
    throw this.refuseRendering(`the construction of ${variableName} (${clientClassName})`);
  }

  /** {@inheritDoc ILanguageProfile.renderEnvironmentRead} Refused: the Go README and snippets write their own calls. */
  renderEnvironmentRead(variable: string): string {
    throw this.refuseRendering(`the read of ${variable}`);
  }

  /**
   * {@inheritDoc ILanguageProfile.renderParamsObject}
   *
   * @remarks
   * Refused: the surface picks the form, `F(...)` fields (v1) or struct literals (v2), and no README
   * is written for Go yet.
   */
  renderParamsObject(params: readonly IRenderedArgument[]): string {
    throw this.refuseRendering(`${params.length} params`);
  }

  /** {@inheritDoc ILanguageProfile.renderArrayLiteral} Refused: the element type picks the Go form. */
  renderArrayLiteral(itemSources: readonly string[]): string {
    throw this.refuseRendering(`an array of ${itemSources.length} items`);
  }

  /** {@inheritDoc ILanguageProfile.renderObjectLiteral} Refused: the surface picks the Go form. */
  renderObjectLiteral(fields: readonly IRenderedArgument[]): string {
    throw this.refuseRendering(`an object of ${fields.length} fields`);
  }

  /** {@inheritDoc ILanguageProfile.renderIteration} Refused: the Go README and snippets write their own calls. */
  renderIteration(itemName: string): string {
    throw this.refuseRendering(`the loop over ${itemName}`);
  }

  /**
   * {@inheritDoc ILanguageProfile.renderAsyncIteration}
   *
   * @remarks
   * Refused: Go has no async loop; its auto-paging reads `iter.Next()`, and no README is written for
   * Go yet.
   */
  renderAsyncIteration(itemName: string): string {
    throw this.refuseRendering(`the async loop over ${itemName}`);
  }

  /**
   * {@inheritDoc ILanguageProfile.renderReadmeSection}
   *
   * @remarks
   * Go: `GoReadmeService`'s, because the text names the module and holds the surface's own forms.
   */
  renderReadmeSection(kind: ReadmeSectionKind, model: ISdkModel): string | null {
    return this.parts.goReadmeService.renderSection(kind, model);
  }

  /**
   * {@inheritDoc ILanguageProfile.renderSnippet}
   *
   * @remarks
   * Go: `GoReadmeService`'s, the README's Usage program around the call (E-10), because the call
   * needs the module's names and the surface's forms, which the shared renderers do not write.
   */
  renderSnippet(parts: ISnippetParts): string | readonly ITargetWarning[] {
    return this.parts.goReadmeService.renderSnippet(parts);
  }

  /** {@inheritDoc ILanguageProfile.renderContributingGuide} */
  renderContributingGuide(model: ISdkModel): string {
    return renderGoContributingGuide(model.client.className);
  }

  /**
   * {@inheritDoc ILanguageProfile.renderApiMdTypes}
   *
   * @remarks
   * Go: the lists are the Go writer's own types, not `typeNames`, which core derives from the
   * TypeScript form (`GoApiMdService.renderTypes`).
   */
  renderApiMdTypes(filePath: string, _typeNames: readonly string[], model: ISdkModel): string[] {
    const location = this.requireWrittenResource(filePath, model);
    return this.parts.goApiMdService.renderTypes(
      location,
      this.listWrittenModels(location.names, model),
      model,
    );
  }

  /** {@inheritDoc ILanguageProfile.renderApiMdMethodLine} */
  renderApiMdMethodLine(method: IMethodModel, owner: IApiMdMethodOwner, model: ISdkModel): string {
    return this.parts.goApiMdService.renderMethodLine(
      method,
      this.requireWrittenResource(owner.filePath, model),
      owner.clientPath,
      model,
    );
  }

  /**
   * Finds the written resource a file holds, which `api.md` names by file.
   *
   * @param filePath - the resource's file, `image.go`.
   * @param model - the SDK model.
   * @returns the resource.
   * @throws UnwritableSdkModelException, as an internal guard, for a file no written resource has.
   */
  private requireWrittenResource(filePath: string, model: ISdkModel): IWrittenResource {
    const location = this.listWrittenResources(model).find(
      (candidate) => candidate.filePath === filePath,
    );
    if (location === undefined) {
      throw this.refuseRendering(`the entries of ${filePath}`);
    }
    return location;
  }

  /**
   * Builds the guard a rendering member throws: `artefactSupport` keeps the README and `api.md` from
   * being built for Go, so only a missed gate reaches one.
   *
   * @param subject - what could not be rendered.
   * @returns the exception to throw.
   */
  private refuseRendering(subject: string): UnwritableSdkModelException {
    return new UnwritableSdkModelException(goTarget, subject, 'the README and api.md');
  }
}
