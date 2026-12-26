import type {
  IMethodModel,
  IMethodStreamingModel,
  IModelDefinition,
  IParameterModel,
  ISdkModel,
  IWebhookUnwrapMethodModel,
} from '@stainlex/sdk-model';
import {
  ArtefactKind,
  createCodeSnippetService,
  type IArtefactSupport,
  type ILanguageProfile,
  type ISnippetParts,
  type ITargetWarning,
  type IWrittenResource,
  ReadmeSectionKind,
  UnwritableSdkModelException,
} from '@stainlex/writer-kit';

import { renderCliContributingGuide } from '../constants/cli-readme-text.constant.js';
import { toShellWord } from '../constants/cli-shell-word.constant.js';
import { cliShapeOwner, cliTarget } from '../constants/cli-target.constant.js';
import { listCommandMethods, listLocatedMethods } from '../constants/cli-written-scope.constant.js';
import type { CliReadmeService } from './cli-readme.service.js';
import type { CliSnippetService } from './cli-snippet.service.js';
import { CliTestValueTypeReader } from './cli.test-value-type-reader.js';

/**
 * The CLI's language profile (F30; M10 task 811): its snippets, its README and its repository files.
 *
 * @remarks
 * - A snippet is one command line, written by `CliSnippetService` with the command's own flags. The CLI
 *   writes its own call (`hasOwnSnippetCall`): a command line has no call expression or client construction
 *   for the shared renderers to build. A model without `targets.cli` has no binary, so asking for its snippet
 *   is refused rather than given an invented name.
 * - The CLI has no `api.md`: `--help` and the man page list its commands. The members that only `api.md`, or
 *   a README of a library, needs are guards.
 */
export class CliLanguageProfile implements ILanguageProfile {
  readonly target = cliTarget;

  /** {@inheritDoc ILanguageProfile.snippetLanguage} The SDKJSON key prefix `cli`. */
  readonly snippetLanguage = cliTarget;

  /** {@inheritDoc ILanguageProfile.hasOwnSnippetCall} The CLI: a command line, from the values. */
  readonly hasOwnSnippetCall = true;

  /** {@inheritDoc ILanguageProfile.artefactSupport} */
  readonly artefactSupport: IArtefactSupport = {
    writtenArtefacts: [
      ArtefactKind.organisationFiles,
      ArtefactKind.license,
      ArtefactKind.readme,
      ArtefactKind.stats,
      ArtefactKind.mockSpec,
    ],
    inapplicableArtefacts: [ArtefactKind.apiMd],
    owner: cliShapeOwner,
  };

  /** {@inheritDoc ILanguageProfile.codeFenceLanguage} A shell command. */
  readonly codeFenceLanguage = 'sh';

  /** {@inheritDoc ILanguageProfile.readmeSectionPlan} M10 plan, task 811. */
  readonly readmeSectionPlan: readonly ReadmeSectionKind[] = [
    ReadmeSectionKind.introduction,
    ReadmeSectionKind.attribution,
    ReadmeSectionKind.installation,
    ReadmeSectionKind.runningLocally,
    ReadmeSectionKind.usage,
    ReadmeSectionKind.environmentVariables,
    ReadmeSectionKind.globalFlags,
    ReadmeSectionKind.fileUploads,
    ReadmeSectionKind.fileEncoding,
    ReadmeSectionKind.sdkLinking,
    ReadmeSectionKind.contributing,
  ];

  readonly apiMdTypesLabel = null;

  readonly hasApiMdTitle = false;

  readonly listsModelOnlyGroupsInResourceOrder = false;

  readonly apiMdSharedGroupHeading = null;

  readonly nullLiteral = 'null';

  /**
   * @param cliSnippetService - writes a method's command line.
   * @param cliReadmeService - writes the README's sections.
   */
  constructor(
    private readonly cliSnippetService: CliSnippetService,
    private readonly cliReadmeService: CliReadmeService,
  ) {}

  /** A guard: only `api.md` links to the client's methods. */
  get clientMethodsFilePath(): string {
    throw this.refuseRendering('the client methods file');
  }

  /** {@inheritDoc ILanguageProfile.renderSnippet} */
  renderSnippet(parts: ISnippetParts): string | ITargetWarning[] {
    const { cliTarget: cliTargetModel } = parts.model;
    if (cliTargetModel === null) {
      throw this.refuseRendering('a command line without targets.cli');
    }
    return this.cliSnippetService.renderSnippet(cliTargetModel.binaryName, parts);
  }

  /** {@inheritDoc ILanguageProfile.renderReadmeSection} */
  renderReadmeSection(kind: ReadmeSectionKind, model: ISdkModel): string | null {
    const usageExample = kind === ReadmeSectionKind.usage ? this.findUsageExample(model) : null;
    return this.cliReadmeService.renderSection(kind, model, usageExample);
  }

  /** {@inheritDoc ILanguageProfile.renderContributingGuide} */
  renderContributingGuide({ client }: ISdkModel): string {
    return renderCliContributingGuide(client.className);
  }

  /** The methods that become commands (`listCommandMethods`), so no other gets a snippet. */
  listWrittenMethods(methods: readonly IMethodModel[]): IMethodModel[] {
    return listCommandMethods(methods);
  }

  /**
   * {@inheritDoc ILanguageProfile.listCallParameters}
   *
   * @remarks
   * The CLI: the SDK model's own parameters, those excluded from the CLI left out, as Go's. The CLI
   * writes its own call (`hasOwnSnippetCall`), so the shared call renderer never reads this; it is
   * the parameter set the command's flags are written from.
   */
  listCallParameters(method: IMethodModel): IParameterModel[] {
    return method.parameters.filter(({ excludedTargets }) => !excludedTargets.includes(cliTarget));
  }

  /**
   * None: a streaming command needs no argument that asks for the stream, since the Go SDK sets it, so its
   * snippet is written as any other's.
   */
  findWrittenStreaming(): IMethodStreamingModel | null {
    return null;
  }

  /** {@inheritDoc ILanguageProfile.toScalarLiteral} A shell word, quoted when it must be. */
  toScalarLiteral(value: string | number | boolean): string {
    return toShellWord(String(value));
  }

  /** A guard: the CLI writes its own names. */
  toMemberName(): string {
    throw this.refuseRendering('a member name');
  }

  /** A guard: the CLI writes its own names. */
  toArgumentName(): string {
    throw this.refuseRendering('an argument name');
  }

  /** A guard: the CLI writes its own names. */
  toClientOptionName(): string {
    throw this.refuseRendering('a client option name');
  }

  /**
   * {@inheritDoc ILanguageProfile.isClientOptionNameFree}
   *
   * @remarks
   * The CLI: always, as a global flag that is taken gets another name. `init` asks every shipped target.
   */
  isClientOptionNameFree(): boolean {
    return true;
  }

  /**
   * {@inheritDoc ILanguageProfile.isClientNameWritable}
   *
   * @remarks
   * The CLI: always, as it has no client class of its own. `init` asks every shipped target.
   */
  isClientNameWritable(): boolean {
    return true;
  }

  /** A guard: the CLI writes its own names. */
  isPackageNameWritable(): boolean {
    throw this.refuseRendering('a package name');
  }

  /** A guard: the CLI writes its own names. */
  toPropertyKey(): string {
    throw this.refuseRendering('a property key');
  }

  /** A guard: the CLI declares no types. */
  toTypeName(): string {
    throw this.refuseRendering('a type name');
  }

  /** A guard: the CLI writes its own names. */
  toTitleWords(): string {
    throw this.refuseRendering('a title');
  }

  /** A guard: the CLI declares no types. */
  toPageAliasName(): string {
    throw this.refuseRendering('a page alias');
  }

  /** A guard: the CLI declares no types. */
  toWebhookEventTypeName(): string {
    throw this.refuseRendering('a webhook event type');
  }

  /** A guard: only `api.md` lists the resources. */
  listWrittenResources(): IWrittenResource[] {
    throw this.refuseRendering('the written resources');
  }

  /** A guard: only `api.md` lists the webhook methods. */
  listWrittenWebhookMethods(): IWebhookUnwrapMethodModel[] {
    throw this.refuseRendering('the webhook methods');
  }

  /** The CLI renames nothing: the Go SDK's names are its own. */
  applyNamingOverrides(model: ISdkModel): ISdkModel {
    return model;
  }

  /** A guard: the CLI declares no models. */
  listWrittenModels(): IModelDefinition[] {
    throw this.refuseRendering('the written models');
  }

  /** A guard: the CLI declares no models. */
  listModelOnlyResourcePaths(): Array<readonly string[]> {
    throw this.refuseRendering('the models-only groups');
  }

  /** A guard: the CLI declares no models. */
  toModelOnlyFilePath(): string {
    throw this.refuseRendering('a models-only file');
  }

  /** A guard: the CLI writes its own README sections. */
  isStreamedResponseKind(): boolean {
    throw this.refuseRendering('a response kind');
  }

  /** A guard: the CLI writes its own README sections. */
  findResponseBodyTypeName(): string | null {
    throw this.refuseRendering('a response type');
  }

  /** A guard: the CLI writes its own README sections. */
  renderArrayLiteral(): string {
    throw this.refuseRendering('a list literal');
  }

  /** A guard: the CLI writes its own README sections. */
  renderObjectLiteral(): string {
    throw this.refuseRendering('an object literal');
  }

  /** A guard: the CLI writes its own README sections. */
  renderClientConstruction(): string {
    throw this.refuseRendering('a client construction');
  }

  /** A guard: the CLI writes its own README sections. */
  renderEnvironmentRead(): string {
    throw this.refuseRendering('an environment read');
  }

  /** A guard: the CLI writes its own README sections. */
  renderParamsObject(): string {
    throw this.refuseRendering('a params object');
  }

  /** A guard: the CLI writes its own README sections. */
  renderIteration(): string {
    throw this.refuseRendering('an iteration');
  }

  /** A guard: the CLI writes its own README sections. */
  renderAsyncIteration(): string {
    throw this.refuseRendering('an iteration');
  }

  /** A guard: the CLI writes no `api.md`. */
  renderApiMdTypes(): string[] {
    throw this.refuseRendering('the api.md types');
  }

  /** A guard: the CLI writes no `api.md`. */
  renderApiMdMethodLine(): string {
    throw this.refuseRendering('an api.md entry');
  }

  /**
   * Finds the command the README shows: that of the first README example, else of the first method, in the
   * config's order, whose command line can be written.
   */
  private findUsageExample(model: ISdkModel): string | null {
    const codeSnippetService = createCodeSnippetService(
      this,
      (snippetModel) => new CliTestValueTypeReader(snippetModel),
    );
    const methods = listLocatedMethods(model);
    const examples = model.readmeExamples.flatMap(({ methodName, resourcePath }) =>
      methods.filter(
        ({ method, resourcePath: path }) =>
          method.name === methodName && path.join('.') === resourcePath.join('.'),
      ),
    );
    for (const located of [...examples, ...methods]) {
      const snippet = codeSnippetService.renderMethodSnippets(model, located)?.defaultSnippet;
      if (snippet !== undefined && snippet !== null) {
        return snippet;
      }
    }
    return null;
  }

  /**
   * Builds the guard a member the CLI has no use for throws.
   *
   * @param subject - what could not be rendered.
   * @returns the exception to throw.
   */
  private refuseRendering(subject: string): UnwritableSdkModelException {
    return new UnwritableSdkModelException(cliTarget, subject, 'the CLI writes no such file');
  }
}
