import type {
  ICasingModel,
  IMethodModel,
  IMethodStreamingModel,
  IModelDefinition,
  IParameterModel,
  IResourceModel,
  ISdkModel,
  IWebhookUnwrapMethodModel,
  ResponseKind,
} from '@stainlex/sdk-model';

import type { ReadmeSectionKind } from '../enums/readme-section-kind.enum.js';
import type { IApiMdMethodOwner } from '../interfaces/i-api-md-method-owner.js';
import type { IArtefactSupport } from '../interfaces/i-artefact-support.js';
import type { IRenderedArgument } from '../interfaces/i-rendered-argument.js';
import type { ISnippetParts } from '../interfaces/i-snippet-parts.js';
import type { ITargetWarning } from '../interfaces/i-target-warning.js';
import type { IWrittenResource } from '../interfaces/i-written-resource.js';
import type { ISdkJsonDeclarationWriter } from './sdk-json-declaration-writer.port.js';

/**
 * What the files beside an SDK's source (the README and `api.md`) need to know of one target's
 * language: how it names things, how it writes a literal, and what it writes and where.
 *
 * @remarks
 * Each target writer provides one (`ISdkTargetWriter.languageProfile`), so the artefacts read a
 * target's rules through this port and never import a target package. Every answer is the one the
 * target's own writer gives, so a README or `api.md` line never names a member the SDK lacks.
 */
export interface ILanguageProfile {
  /** The target this profile describes, e.g. `typescript`; the same as its writer's. */
  readonly target: string;
  /** The source file that holds the methods declared on the client itself, e.g. `src/resources/top-level.ts`. */
  readonly clientMethodsFilePath: string;
  /**
   * The artefacts this target is given, and who writes the rest: an artefact the profile does not
   * provide is not written, and core raises one Warning for it (ruling ON-25), so no output carries
   * another language's text (P2).
   */
  readonly artefactSupport: IArtefactSupport;
  /**
   * Names a member reached through the client: a resource's property or a method, e.g.
   * `client.accounts.create`.
   *
   * @param name - the snake_case name from the config.
   * @param casing - the SDK model's casing.
   * @returns the member's name in the target.
   */
  toMemberName(name: string, casing: ICasingModel): string;
  /**
   * Names a method's positional argument, as its signature declares it.
   *
   * @param name - the parameter's name in the SDK model.
   * @param casing - the SDK model's casing.
   * @returns the argument's name in the target.
   */
  toArgumentName(name: string, casing: ICasingModel): string;
  /**
   * Names a client option, as the client's constructor takes it.
   *
   * @param name - the option's name in the config.
   * @param casing - the SDK model's casing.
   * @returns the option's name in the target.
   */
  toClientOptionName(name: string, casing: ICasingModel): string;
  /**
   * Whether a client option of this name can be written beside the client's own members: the target
   * would not declare it twice, as it would an option named like a member of the client, a name its
   * constructor already takes, or a security scheme's credential helper.
   *
   * @param optionName - the option's snake_case name in the config, cased with the default casing a
   *   config with no `custom_casings` has.
   * @param schemeNames - the names of every security scheme, whose helpers the option must not take.
   * @returns `true` when the name is free in this target.
   */
  isClientOptionNameFree(optionName: string, schemeNames: readonly string[]): boolean;
  /**
   * Whether the client's class can be named after an organization: a class name starts with a letter,
   * and is no name the target reserves. `init` asks before it guesses `organization.name`.
   *
   * @param organizationName - the name as `organization.name` would hold it, cased with the default
   *   casing a config with no `custom_casings` has.
   * @returns `true` when the target can declare the class.
   */
  isClientNameWritable(organizationName: string): boolean;
  /**
   * Whether an SDK can have this package name: the target can import it, and it hides no module the
   * SDK or its tests use. `init` asks before it guesses a package name.
   *
   * @param packageName - the package name as the target's `package_name` would hold it.
   * @returns `true` when the name is usable.
   */
  isPackageNameWritable(packageName: string): boolean;
  /**
   * Whether a declared model can have this class name beside what the SDK itself declares. `init` asks
   * before it names a model after a component schema. Absent when the target's own names take none.
   *
   * @param className - the model's PascalCase name.
   * @returns `true` when the name is free in this target.
   */
  isModelNameFree?(className: string): boolean;
  /**
   * Writes the key of a field in an object literal: as written when it is an identifier, quoted
   * otherwise.
   *
   * @param name - the field's name.
   * @returns the key, as source text.
   */
  toPropertyKey(name: string): string;
  /**
   * Names a type or a class, e.g. a page class or a models-only resource's title.
   *
   * @param name - the snake_case name.
   * @param casing - the SDK model's casing.
   * @returns the type's name in the target.
   */
  toTypeName(name: string, casing: ICasingModel): string;
  /**
   * Writes a name as capitalised words, as the README's placeholder values read, e.g. `Api Key`.
   *
   * @param name - the snake_case name.
   * @param casing - the SDK model's casing.
   * @returns the words.
   */
  toTitleWords(name: string, casing: ICasingModel): string;
  /**
   * Names the alias of a paginated method's page, declared beside its models (F13).
   *
   * @param itemName - the page item's type name: a declared model's, or an inferred response name.
   * @param schemeName - the pagination scheme's config name, which names the page class.
   * @param casing - the SDK model's casing.
   * @returns the alias's name, e.g. `CardsPage` or `CardsCursorPage`.
   */
  toPageAliasName(itemName: string, schemeName: string, casing: ICasingModel): string;
  /**
   * Names the event union a webhook-unwrap method returns (F17).
   *
   * @param resourceClassName - the resource's class name, as `IWrittenResource.className` gives it.
   * @param method - the webhook-unwrap method.
   * @param casing - the SDK model's casing.
   * @returns the union's name.
   */
  toWebhookEventTypeName(
    resourceClassName: string,
    method: IWebhookUnwrapMethodModel,
    casing: ICasingModel,
  ): string;
  /**
   * Writes a scalar as a literal, escaped as the writer's own literals are.
   *
   * @param value - the value.
   * @returns the literal, as source text.
   */
  toScalarLiteral(value: string | number | boolean): string;
  /**
   * Finds how the target streams one method (F14).
   *
   * @param method - a method the SDK writes.
   * @returns its streaming model, or `null` when it does not stream in this target.
   */
  findWrittenStreaming(method: IMethodModel): IMethodStreamingModel | null;
  /**
   * Lists the resources the target writes, with where each goes.
   *
   * @param model - the SDK model.
   * @returns the resources, depth first, in the order the writer writes them.
   */
  listWrittenResources(model: ISdkModel): IWrittenResource[];
  /**
   * Lists the methods the target writes.
   *
   * @param methods - a resource's or the client's methods.
   * @returns those not excluded from the target, in order.
   */
  listWrittenMethods(methods: readonly IMethodModel[]): IMethodModel[];
  /**
   * Lists the parameters a method's signature takes, each named, and placed as a positional or a
   * keyword argument, as the target writes it, for a call the shared renderer writes (F34, F36).
   *
   * @remarks
   * Required of every profile, so `MethodCallRenderService` has one source and no fallback that
   * would silently name an argument the SDK lacks. A profile that writes its own call
   * (`hasOwnSnippetCall`, Go) is not asked: it answers with the SDK model's written parameters.
   *
   * @param method - a method the target writes.
   * @returns the parameters in the method's order, without those excluded from the target.
   */
  listCallParameters(method: IMethodModel): IParameterModel[];
  /**
   * Lists the webhook-unwrap methods the target writes for one resource (F17).
   *
   * @param resource - a resource the target writes.
   * @returns its webhook-unwrap methods not excluded from the target, in config order.
   */
  listWrittenWebhookMethods(resource: IResourceModel): IWebhookUnwrapMethodModel[];
  /**
   * Applies the target's naming overrides to the SDK model (`type_name`), as its writer does before
   * it writes, so a file that names the SDK's types names them as the SDK exports them.
   *
   * @param model - the SDK model.
   * @returns the model the writer writes: the same model when the target renames nothing.
   */
  applyNamingOverrides(model: ISdkModel): ISdkModel;
  /**
   * Lists the models a resource declares that the target writes.
   *
   * @param resourcePath - the declaring resource's snake_case names from the top.
   * @param model - the SDK model.
   * @returns the models, in the SDK model's order.
   */
  listWrittenModels(resourcePath: readonly string[], model: ISdkModel): IModelDefinition[];
  /**
   * Lists the resources that declare written models but are not written resources, such as
   * `$shared`.
   *
   * @param model - the SDK model.
   * @returns their resource paths, in the order their first model comes.
   */
  listModelOnlyResourcePaths(model: ISdkModel): Array<readonly string[]>;
  /**
   * Names the file a models-only resource's models are written to.
   *
   * @param resourcePath - the resource's snake_case names from the top.
   * @returns the file's path, relative to the SDK's root.
   */
  toModelOnlyFilePath(resourcePath: readonly string[]): string;
  /**
   * Whether a method of this response kind is read as a stream, so declares no response type.
   *
   * @param responseKind - the method's response kind.
   * @returns `true` for a streamed kind.
   */
  isStreamedResponseKind(responseKind: ResponseKind): boolean;
  /**
   * Names the type a method resolves to when its body is not read as a model, e.g. a binary body.
   *
   * @param responseKind - the method's response kind.
   * @returns the type's name, or `null` when the kind resolves to the method's response type.
   */
  findResponseBodyTypeName(responseKind: ResponseKind): string | null;
  /** The language tag a README code fence takes for this target's source, e.g. `ts` or `python` (ON-7). */
  readonly codeFenceLanguage: string;
  /**
   * The sections this target's README has, in order. A section the SDK has no feature for is left
   * out when the README is written; a target whose README is not written yet (`artefactSupport`)
   * lists none (ON-7).
   */
  readonly readmeSectionPlan: readonly ReadmeSectionKind[];
  /**
   * Writes a README section whose text the target owns, for a target whose section text depends on
   * what only its writer resolves (its module, its surface). A target that leaves it out has its
   * sections written by the artefacts package's own services, and their calls rendered through the
   * members below.
   *
   * @remarks
   * Providing this member also stops `ReadmeFileService` from rendering the model's README examples
   * as slot calls (`buildSlotCalls`): a target that owns its section text renders no call, so the
   * members below that render one need not be written.
   *
   * @param kind - a kind of the profile's `readmeSectionPlan`.
   * @param model - the SDK model.
   * @returns the section, or `null` for one the SDK, or the surface the SDK is written as, has no
   *   feature for.
   */
  renderReadmeSection?(kind: ReadmeSectionKind, model: ISdkModel): string | null;
  /**
   * Writes the README's "MCP Server" section, for a target whose SDK ships an MCP server (F31, M9 task 756).
   *
   * @param model - the SDK model.
   * @returns the section, or `null` when the SDK has no MCP server. A target that leaves it out has none.
   */
  renderMcpServerSection?(model: ISdkModel): string | null;
  /**
   * Writes the whole `CONTRIBUTING.md`, for a target whose guide is not the TypeScript one the
   * artefacts package writes by default (F34, F23).
   *
   * @param model - the SDK model.
   * @returns the file's text.
   */
  renderContributingGuide?(model: ISdkModel): string;
  /**
   * Names the base class a resource has when the target writes tree-shakable clients, so the README
   * can import it. Left out by a target that has none (F21, M5c task 507).
   *
   * @param className - the resource's class name.
   * @returns the base class's name.
   */
  toBaseClassName?(className: string): string;
  /**
   * The label above each group's types in `api.md`, e.g. `Types:`; `null` for a target whose
   * `renderApiMdTypes` lines carry their own labels (Go writes `Params Types:` and `Response Types:`).
   */
  readonly apiMdTypesLabel: string | null;
  /** Whether `api.md` starts with a `# <Client>` title line; a target whose `api.md` starts at its first group has none (F34). */
  readonly hasApiMdTitle: boolean;
  /**
   * Whether `api.md` lists a models-only resource that is not `$shared` where the resource stands
   * in the config, under a heading for each ancestor with none of its own, rather than before the
   * resources with `$shared` (F34).
   */
  readonly listsModelOnlyGroupsInResourceOrder: boolean;
  /**
   * The heading of the `$shared` group in `api.md` when the target titles it other than by its
   * resource name, and lists its types with no `Types:` label (Python: `# Shared Types`,
   * `O api.md:1-5@b90fe1f`); `null` for a target that titles it `Shared`, labelled like any group.
   */
  readonly apiMdSharedGroupHeading: string | null;
  /** The literal for `null` in an example's value: `null` or `None`. */
  readonly nullLiteral: string;
  /**
   * Renders the items of an array value in an example (ON-7).
   *
   * @param itemSources - the items, rendered, in order.
   * @returns the array literal, as source text.
   */
  renderArrayLiteral(itemSources: readonly string[]): string;
  /**
   * Renders the fields of an object value in an example (ON-7).
   *
   * @param fields - the fields, in order: each name is the wire name, unquoted, and each value rendered.
   * @returns the object literal, as source text; `{}` when there is no field.
   */
  renderObjectLiteral(fields: readonly IRenderedArgument[]): string;
  /**
   * Renders the construction of the client, as an example's first statement (ON-7).
   *
   * @param variableName - the name the client is assigned to.
   * @param clientClassName - the client class's name.
   * @param optionArguments - the constructor's options, rendered, in order.
   * @returns the statement, as source text.
   */
  renderClientConstruction(
    variableName: string,
    clientClassName: string,
    optionArguments: readonly IRenderedArgument[],
  ): string;
  /**
   * Renders a read of an environment variable, as an option's value in an example (ON-7).
   *
   * @param variable - the environment variable's name.
   * @returns the expression, as source text.
   */
  renderEnvironmentRead(variable: string): string;
  /**
   * Renders a method's params, as the arguments of an example call (ON-7).
   *
   * @param params - the params, rendered, in order.
   * @returns the argument list's source text, without the surrounding parentheses.
   */
  renderParamsObject(params: readonly IRenderedArgument[]): string;
  /**
   * Renders the head of a loop over every item a collection holds (ON-7).
   *
   * @param itemName - the loop variable's name.
   * @param iterableSource - what the loop reads, as source text.
   * @returns the loop's opening line, as source text; the caller writes its body and its close.
   */
  renderIteration(itemName: string, iterableSource: string): string;
  /**
   * Renders the head of a loop that awaits each item: a stream's events, or every item of a paginated
   * call across its pages (ON-7).
   *
   * @param itemName - the loop variable's name.
   * @param iterableSource - what the loop reads, as source text.
   * @returns the loop's opening line, as source text; the caller writes its body and its close.
   */
  renderAsyncIteration(itemName: string, iterableSource: string): string;
  /**
   * Renders the entries of a `Types:` list in `api.md`: each type, linked to the file that declares
   * it (F34).
   *
   * @param filePath - the file that declares the types, relative to the SDK's root.
   * @param typeNames - the types' names, in declaration order.
   * @param model - the SDK model, for a target whose types are not in the file `filePath` names
   *   (Python's are in a `types/` package of the resource's).
   * @returns the list's lines, in the target's form; none when there is no type.
   */
  renderApiMdTypes(filePath: string, typeNames: readonly string[], model: ISdkModel): string[];
  /**
   * Renders the entry of one HTTP method in `api.md`: the call as the SDK writes it, linked to the
   * file that holds it, and what it resolves to (F34).
   *
   * @param method - a method the target writes.
   * @param owner - where the method is reached and written.
   * @param model - the SDK model, whose casing names the method, its arguments and its types.
   * @returns the entry's line.
   */
  renderApiMdMethodLine(method: IMethodModel, owner: IApiMdMethodOwner, model: ISdkModel): string;
  /**
   * The language a snippet is keyed by in SDKJSON (`snippets['<language>.default']`), such as
   * `typescript`, `python` or `go`; `null` for a profile that writes no snippet (F36, D173).
   */
  readonly snippetLanguage: string | null;
  /**
   * Whether the profile writes a snippet's call and client construction itself, from
   * `ISnippetParts.valueSource` (Go: the module's names and the surface's forms), instead of taking
   * them from the shared renderers (`MethodCallRenderService`, `ClientConstructionRenderService`).
   * `true` leaves `ISnippetParts.call` and `clientConstruction` `null` (F36, D173).
   */
  readonly hasOwnSnippetCall: boolean;
  /**
   * Writes one method's snippet: a whole program in the README's form, its import, the client's
   * construction, the call and a use of the result (F36, D173, E-10).
   *
   * @param parts - the method, its values, and the call and construction in README form when the
   *   shared renderers write them.
   * @returns the snippet, LF line ends, no trailing LF; or, when the target cannot write the call,
   *   the findings that say why (`Test/ValueOmitted` for a value, the target's `Unsupported/*` code
   *   otherwise), never empty.
   */
  renderSnippet(parts: ISnippetParts): string | readonly ITargetWarning[];
  /**
   * Writes the language's SDKJSON declarations, `decls[<snippetLanguage>]` (F45, D172); absent for a
   * profile that writes none, whose `decls` entry is `{}`.
   *
   * @remarks
   * Optional, because a target with no SDK source (the CLI until M10) has none to read back. The
   * TypeScript, Python and Go profiles have one (M20 task 1570).
   */
  readonly declarationWriter?: ISdkJsonDeclarationWriter;
  /**
   * The class the SDK raises for an error response: by status code, `5XX` for every other server error, and `default`
   * for any status not named (F16, F45, M20 task 1573). Absent for a profile whose target raises none.
   */
  readonly errorClassNames?: Readonly<Record<string, string>>;
}
