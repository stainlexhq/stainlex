import type {
  IMethodModel,
  IMethodStreamingModel,
  IModelDefinition,
  IParameterModel,
  ISdkModel,
  IWebhookUnwrapMethodModel,
} from '@stainlex/sdk-model';
import {
  type IArtefactSupport,
  type ILanguageProfile,
  type ISnippetParts,
  type ISnippetValueSource,
  type IWrittenResource,
  type ReadmeSectionKind,
  TestValueKind,
  UnwritableSdkModelException,
} from '@stainlex/writer-kit';

import { toTypedCommand } from '../constants/cli-command-name.constant.js';
import { cliShapeOwner, cliTarget } from '../constants/cli-target.constant.js';
import { listCommandMethods } from '../constants/cli-written-scope.constant.js';

/** A shell word that needs no quoting: letters, digits and the punctuation a shell leaves alone. */
const bareShellWordPattern = /^[\w./:@%+=,-]+$/u;

/**
 * The CLI's language profile (F30; M8 task 713): a preview scaffold that writes the CLI's snippet,
 * `<binary> <resource> <method> --flag value`, and nothing else yet.
 *
 * @remarks
 * - The snippet is one command line: the binary (`targets.cli.binary_name`, else the name the SDK
 *   model derives, M8 task 707), the resource path in kebab case joined with `:` (M10 design §3.1),
 *   the method in kebab case, then one `--<name> <value>` per scalar the snippet's values set. A
 *   value a shell would split or expand is single-quoted. A model without `targets.cli` has no
 *   binary, so asking for its snippet is refused rather than given an invented name.
 * - The flag rules are the scaffold's own, and M10 task 807 replaces them: names are kebab-cased by
 *   replacing `_` alone (807 cases them through the SDK model's casing), flags come in parameter
 *   order (807 uses `schema-property-order`, M10 appendix §C.4), a boolean is written
 *   `--flag true` (807 fixes the bool-flag form), and lists, objects and files are left out.
 * - It writes its own call (`hasOwnSnippetCall`): a command line has no call expression or client
 *   construction for the shared renderers to build.
 * - Every artefact member is a guard: `artefactSupport` lists none, so the README and `api.md` are
 *   never built for the CLI and only a missed gate reaches one. M10 task 811 writes them.
 */
export class CliLanguageProfile implements ILanguageProfile {
  readonly target = cliTarget;

  /** {@inheritDoc ILanguageProfile.snippetLanguage} The SDKJSON key prefix `cli`. */
  readonly snippetLanguage = cliTarget;

  /** {@inheritDoc ILanguageProfile.hasOwnSnippetCall} The CLI: a command line, from the values. */
  readonly hasOwnSnippetCall = true;

  /** No artefact yet: M10 task 811 writes the README and the repository files. */
  readonly artefactSupport: IArtefactSupport = { writtenArtefacts: [], owner: cliShapeOwner };

  /** {@inheritDoc ILanguageProfile.codeFenceLanguage} A shell command. */
  readonly codeFenceLanguage = 'sh';

  readonly readmeSectionPlan: readonly ReadmeSectionKind[] = [];

  readonly apiMdTypesLabel = null;

  readonly hasApiMdTitle = false;

  readonly listsModelOnlyGroupsInResourceOrder = false;

  readonly apiMdSharedGroupHeading = null;

  readonly nullLiteral = 'null';

  /** The CLI has no client methods file yet: a guard, as for every artefact member. */
  get clientMethodsFilePath(): string {
    throw this.refuseRendering('the client methods file');
  }

  /** {@inheritDoc ILanguageProfile.renderSnippet} */
  renderSnippet({ model, located, valueSource }: ISnippetParts): string {
    if (model.cliTarget === null) {
      throw this.refuseRendering('a command line without targets.cli');
    }
    const { binaryName } = model.cliTarget;
    const flags = located.method.parameters.flatMap((parameter) =>
      this.renderFlag(parameter, valueSource),
    );
    return [binaryName, toTypedCommand(located.resourcePath, located.method.name), ...flags].join(
      ' ',
    );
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

  /** No streamed command yet: M10 task 794's `streaming` handler writes one. */
  findWrittenStreaming(): IMethodStreamingModel | null {
    return null;
  }

  /** {@inheritDoc ILanguageProfile.toScalarLiteral} A shell word, quoted when it must be. */
  toScalarLiteral(value: string | number | boolean): string {
    const text = String(value);
    return bareShellWordPattern.test(text) ? text : `'${text.replaceAll("'", `'\\''`)}'`;
  }

  /** A guard: the CLI's names are M10's. */
  toMemberName(): string {
    throw this.refuseRendering('a member name');
  }

  /** A guard: the CLI's names are M10's. */
  toArgumentName(): string {
    throw this.refuseRendering('an argument name');
  }

  /** A guard: the CLI's names are M10's. */
  toClientOptionName(): string {
    throw this.refuseRendering('a client option name');
  }

  /** A guard: the CLI's names are M10's. */
  isClientOptionNameFree(): boolean {
    throw this.refuseRendering('a client option name');
  }

  /** A guard: the CLI has no client class of its own. */
  isClientNameWritable(): boolean {
    throw this.refuseRendering('a client name');
  }

  /** A guard: the CLI's names are M10's. */
  isPackageNameWritable(): boolean {
    throw this.refuseRendering('a package name');
  }

  /** A guard: the CLI's names are M10's. */
  toPropertyKey(): string {
    throw this.refuseRendering('a property key');
  }

  /** A guard: the CLI declares no types. */
  toTypeName(): string {
    throw this.refuseRendering('a type name');
  }

  /** A guard: the CLI's names are M10's. */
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

  /** A guard: the README and `api.md` list resources, and the CLI writes neither yet. */
  listWrittenResources(): IWrittenResource[] {
    throw this.refuseRendering('the written resources');
  }

  /** A guard: the README and `api.md` list webhook methods, and the CLI writes neither yet. */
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

  /** A guard: the README is M10's. */
  isStreamedResponseKind(): boolean {
    throw this.refuseRendering('a response kind');
  }

  /** A guard: the README is M10's. */
  findResponseBodyTypeName(): string | null {
    throw this.refuseRendering('a response type');
  }

  /** A guard: the README is M10's. */
  renderArrayLiteral(): string {
    throw this.refuseRendering('a list literal');
  }

  /** A guard: the README is M10's. */
  renderObjectLiteral(): string {
    throw this.refuseRendering('an object literal');
  }

  /** A guard: the README is M10's. */
  renderClientConstruction(): string {
    throw this.refuseRendering('a client construction');
  }

  /** A guard: the README is M10's. */
  renderEnvironmentRead(): string {
    throw this.refuseRendering('an environment read');
  }

  /** A guard: the README is M10's. */
  renderParamsObject(): string {
    throw this.refuseRendering('a params object');
  }

  /** A guard: the README is M10's. */
  renderIteration(): string {
    throw this.refuseRendering('an iteration');
  }

  /** A guard: the README is M10's. */
  renderAsyncIteration(): string {
    throw this.refuseRendering('an iteration');
  }

  /** A guard: the CLI writes no `api.md` (M10 task 811). */
  renderApiMdTypes(): string[] {
    throw this.refuseRendering('the api.md types');
  }

  /** A guard: the CLI writes no `api.md` (M10 task 811). */
  renderApiMdMethodLine(): string {
    throw this.refuseRendering('an api.md entry');
  }

  /**
   * Writes one parameter's flag, when the snippet's values set it to a scalar.
   *
   * @returns `--<name> <value>`, or nothing for a parameter left out, client-managed or not scalar.
   */
  private renderFlag(parameter: IParameterModel, valueSource: ISnippetValueSource): string[] {
    const isSent = parameter.isRequired || valueSource.includesOptional;
    if (parameter.isClientManaged || !isSent || !valueSource.isSet(parameter)) {
      return [];
    }
    const value = valueSource.resolveValue(parameter);
    if (value?.kind !== TestValueKind.scalar || value.value === null) {
      return [];
    }
    return [`--${this.toKebabCase(parameter.name)} ${this.toScalarLiteral(value.value)}`];
  }

  /** Writes a parameter name in kebab case: `account_id` becomes `account-id` (M10 task 807 replaces it). */
  private toKebabCase(name: string): string {
    return name.replaceAll('_', '-');
  }

  /**
   * Builds the guard an artefact member throws.
   *
   * @param subject - what could not be rendered.
   * @returns the exception to throw.
   */
  private refuseRendering(subject: string): UnwritableSdkModelException {
    return new UnwritableSdkModelException(
      cliTarget,
      subject,
      `the CLI target is a preview; ${cliShapeOwner} writes it`,
    );
  }
}
