import { type IModelDefinition, TypeReferenceKind } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';

import { sharedPackageName } from '../constants/go-target.constant.js';
import {
  isDeclaredInResource,
  isSharedModel,
  listReferencedModelNames,
} from '../constants/go-written-scope.constant.js';
import { toGoStringLiteral } from '../constants/go-string-literal.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';
import type { GoResourceFileService } from './go-resource-file.service.js';
import type { GoSourceService } from './go-source.service.js';
import type { GoTypeService } from './go-type.service.js';
import type { V1ResourceFileService } from './v1-resource-file.service.js';

/** An exported type declaration at the top level: `type Name ...`. */
const typeDeclarationPattern = /^type ([A-Z]\w*) /;

/** An exported constant of a `const (` block: `<tab>Name Type = "value"`, aligned by gofmt. */
const constantDeclarationPattern = /^\t([A-Z]\w*)\s+\S+\s+= "(.*)"$/;

/** The generated sentence a params struct's comment holds beside the model's description. */
const generatedRequiredPattern = /^\/\/ The propert(?:y|ies) /;

/** Why a `$shared` open enum is refused, in the diagnostic that names it. */
const sharedOpenEnumReason =
  'a shared open enum (no pin in A@80df704 or H@8dd4897: both open enums are root models, and neither SDK has one in shared/ or aliases.go)';

/**
 * Why a `$shared` model is refused on v1 unless it is an object: O's two shared models are objects
 * used in responses (O:shared/shared.go@f279718), and L's objects used in requests are written as
 * their params form (L:shared/shared.go:28,69,93@008aeaf); L's shared enums (L:shared/shared.go:13@008aeaf)
 * are not written yet.
 */
const sharedV1Reason =
  'a shared model v1 does not write yet: only an object (O:shared/shared.go@f279718, L:shared/shared.go:69@008aeaf)';

/** The private aliases of the param embeds, which the package declares before its models (H:shared/shared.go:13-17@8dd4897). */
const embedAliasDeclarations: readonly string[] = [
  '// aliased to make [param.APIUnion] private when embedding\ntype paramUnion = param.APIUnion',
  '// aliased to make [param.APIObject] private when embedding\ntype paramObj = param.APIObject',
];

/**
 * Writes `shared/shared.go`, the package of the config's `$shared` models, and the aliases the
 * root package declares for them, on v2 (H:shared/shared.go@8dd4897, H:aliases.go:19-35@8dd4897)
 * and on v1 (O:shared/shared.go, O:aliases.go:10-61@f279718; task 636 B3-v1).
 *
 * @remarks
 * - Each model is written as it is in a resource file (`GoResourceFileService.renderModels`): its
 *   response struct, inline enums and unions, then its params form. The models follow in name
 *   order (A:shared/shared.go:20-332@80df704: `APIErrorObject` to `RateLimitError`). The
 *   type's Go name is the model's name verbatim, so the sort is on the Go name. That the cause is
 *   the name and not the spec's order is UNCONFIRMED: A's cached spec lists `components.schemas`
 *   alphabetically too (anthropic-04225437-openapi.yml), so A cannot tell the two apart.
 * - The file is written only when a `$shared` model is: no pin shows an empty `shared/shared.go`,
 *   whose imports would be unused.
 * - Root files refer to a model as `shared.<Name>` (H:instance.go:1138@8dd4897), and `aliases.go`
 *   aliases every exported type the file declares, and every constant of its enums, in file order
 *   (H:aliases.go:19-35@8dd4897; A:aliases.go:17-80@80df704). An alias's comment is the type's own,
 *   without the generated "The property X is required" sentence, then `This is an alias to an
 *   internal type.` (H:aliases.go:22-26,34-35@8dd4897); that an object's description is kept the
 *   same way is UNCONFIRMED, as no pinned shared object has one.
 * - A `$shared` model that uses a model of a resource is refused (`GoUnwritableShapeFinder`): package
 *   `shared` cannot import the root package. So is a `$shared` open enum: no pin shows one, and its
 *   alias in `aliases.go` could not carry the constants' `Deprecated:` comments.
 * - On v1 each model is written by `V1ResourceFileService`, with no param embed aliases (O's file
 *   imports only `apijson`), and only an object model is written: one used in responses as its
 *   struct (O:shared/shared.go@f279718), one used in requests as its `<Model>Param` form after it,
 *   aliased in `aliases.go` too (L:shared/shared.go:28,69@008aeaf, L:aliases.go:24-27@008aeaf).
 *   L's shared enums alias their constants in a form of their own ("This is an alias to an internal
 *   value.", L:aliases.go:17-18@008aeaf), not written yet.
 */
export class SharedFileService {
  /**
   * @param goResourceFileService - writes each model's declarations and imports.
   * @param goSourceService - lays out the imports as gofmt does.
   * @param goTypeService - recognises a shared open enum.
   * @param v1ResourceFileService - writes each model's declarations and imports on v1.
   */
  constructor(
    private readonly goResourceFileService: GoResourceFileService,
    private readonly goSourceService: GoSourceService,
    private readonly goTypeService: GoTypeService,
    private readonly v1ResourceFileService: V1ResourceFileService,
  ) {}

  /**
   * Lists the `$shared` models v2 writes, in name order.
   *
   * @param context - the SDK model.
   * @returns the models.
   */
  listModels(context: IGoTypeContext): IModelDefinition[] {
    return context.model.models
      .filter((definition) => isSharedModel(definition))
      .sort((first, second) => Number(first.name > second.name) - Number(first.name < second.name));
  }

  /**
   * Finds what keeps a model from being placed: a model of a resource is placed in that written
   * resource's file, a sub-resource's included, refused for a union variant that is a shared model (Go cannot define
   * the union's marker method on a type of package `shared`); a `$shared` model on v2 in
   * `shared/shared.go`, refused for each model it uses that is not shared (package `shared` cannot
   * import the root package) and when it is an open enum (no pin); on v1 the same, refused unless it
   * is an object (`sharedV1Reason`).
   *
   * @param definition - a declared model.
   * @param resources - the written resources, sub-resources included.
   * @param context - the SDK model and its naming.
   * @returns the problems, none when it is placed.
   */
  listPlacementProblems(
    definition: IModelDefinition,
    resources: readonly IGoWrittenResource[],
    context: IGoTypeContext,
  ): string[] {
    if (isSharedModel(definition)) {
      const isV2 = context.namingContext.surface === GoSurface.v2;
      const isV1Object = definition.nonObjectType === null;
      const isOpenEnum = isV2 && this.goTypeService.toOpenEnum(definition, context) !== null;
      return [
        ...(isOpenEnum ? [sharedOpenEnumReason] : []),
        ...(isV2 || isV1Object ? [] : [sharedV1Reason]),
        ...this.listUnsharedModelUses(definition, context).map(
          (name) => `uses the model ${name}, which is not shared (Model/SharedUsesUnshared)`,
        ),
      ];
    }
    const isInWrittenResource = resources.some((resource) =>
      isDeclaredInResource(definition, resource),
    );
    return isInWrittenResource
      ? this.listSharedVariants(definition, context).map(
          (name) => `union variant ${name} is a shared model`,
        )
      : ['declared outside a written resource'];
  }

  /**
   * Lists the shared models that are variants of the unions a model of a resource holds, its own
   * and its properties' inline unions.
   */
  private listSharedVariants(definition: IModelDefinition, context: IGoTypeContext): string[] {
    const sharedNames = this.listModels(context).map(({ name }) => name);
    const unions = [definition.nonObjectType, ...definition.properties.map(({ type }) => type)];
    const variantNames = unions.flatMap((type) =>
      type?.kind === TypeReferenceKind.union
        ? type.variants.flatMap(({ type: variant }) => listReferencedModelNames(variant))
        : [],
    );
    return [...new Set(variantNames)].filter((name) => sharedNames.includes(name));
  }

  /**
   * Lists the models a `$shared` model uses that are not shared: package `shared` cannot import the
   * root package, where a resource's models are written.
   *
   * @param definition - a `$shared` model.
   * @param context - the SDK model.
   * @returns each such model's name, once, in the order the model reaches them.
   */
  private listUnsharedModelUses(definition: IModelDefinition, context: IGoTypeContext): string[] {
    const sharedNames = this.listModels(context).map(({ name }) => name);
    const types = [
      ...definition.properties.map(({ type }) => type),
      ...(definition.nonObjectType === null ? [] : [definition.nonObjectType]),
    ];
    return [...new Set(types.flatMap(listReferencedModelNames))].filter(
      (name) => !sharedNames.includes(name),
    );
  }

  /**
   * Writes `shared/shared.go`.
   *
   * @param context - the SDK.
   * @returns the file, or `null` when no `$shared` model is written.
   */
  buildFile(context: IGoSdkContext): IOutputFile | null {
    const models = this.listModels(context);
    if (models.length === 0) {
      return null;
    }
    const sharedContext = this.toSharedContext(context);
    const isV2 = context.namingContext.surface === GoSurface.v2;
    const imports = this.goSourceService.renderImports([
      ...new Set([
        ...(isV2 ? [`${context.modulePath}/packages/param`] : []),
        ...this.resolveModelWriter(context).listModelFileImports(models, sharedContext),
      ]),
    ]);
    const body = [
      ...(isV2 ? embedAliasDeclarations : []),
      ...this.resolveModelWriter(context).renderModels(models, sharedContext),
    ].join('\n\n');
    return {
      path: `${sharedPackageName}/${sharedPackageName}.go`,
      content: `${context.header}package ${sharedPackageName}\n\n${imports}${body}\n`,
    };
  }

  /**
   * Lists the root package's aliases of the shared types: one declaration per exported type, and
   * per enum constant, in the file's order.
   *
   * @param context - the SDK.
   * @returns the declarations, none when no `$shared` model is written.
   */
  listAliasDeclarations(context: IGoSdkContext): string[] {
    const source = this.resolveModelWriter(context)
      .renderModels(this.listModels(context), this.toSharedContext(context))
      .join('\n\n');
    const aliases: string[] = [];
    let comment: string[] = [];
    for (const line of source.split('\n')) {
      if (line.startsWith('//')) {
        comment.push(line);
        continue;
      }
      const typeName = typeDeclarationPattern.exec(line)?.[1];
      const constant = constantDeclarationPattern.exec(line);
      if (typeName !== undefined) {
        aliases.push(this.toTypeAlias(typeName, comment));
      } else if (constant?.[1] !== undefined) {
        aliases.push(
          `// ${this.toConstantAliasComment(constant[2] ?? '', context)}\nconst ${constant[1]} = ${sharedPackageName}.${constant[1]}`,
        );
      }
      comment = [];
    }
    return aliases;
  }

  /** The resource file writer of the SDK's surface, which writes the models' declarations. */
  private resolveModelWriter(
    context: IGoSdkContext,
  ): GoResourceFileService | V1ResourceFileService {
    return context.namingContext.surface === GoSurface.v2
      ? this.goResourceFileService
      : this.v1ResourceFileService;
  }

  /**
   * A constant alias's comment: v2's `Equals "<value>"` (H:aliases.go@8dd4897), v1's "This is an
   * alias to an internal value." (L:aliases.go:17-21@008aeaf).
   */
  private toConstantAliasComment(value: string, context: IGoSdkContext): string {
    return context.namingContext.surface === GoSurface.v2
      ? `Equals ${toGoStringLiteral(value)}`
      : 'This is an alias to an internal value.';
  }

  /** The SDK as package `shared` writes it: named `shared`, where a `$shared` model is named bare. */
  private toSharedContext(context: IGoSdkContext): IGoSdkContext {
    return { ...context, packageName: sharedPackageName, isSharedPackage: true };
  }

  /** One type's alias: its description, then the sentence, then the declaration. */
  private toTypeAlias(typeName: string, comment: readonly string[]): string {
    const generatedIndex = comment.findIndex((line) => generatedRequiredPattern.test(line));
    const description = (generatedIndex < 0 ? comment : comment.slice(0, generatedIndex)).filter(
      (line, index, lines) => !(line === '//' && index === lines.length - 1),
    );
    return [
      ...description,
      ...(description.length === 0 ? [] : ['//']),
      '// This is an alias to an internal type.',
      `type ${typeName} = ${sharedPackageName}.${typeName}`,
    ].join('\n');
  }
}
