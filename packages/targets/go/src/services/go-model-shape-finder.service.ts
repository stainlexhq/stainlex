import {
  type IModelDefinition,
  type ISdkModel,
  ModelWireUse,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import {
  DiagnosticSeverity,
  type IShapeRefusal,
  type ITargetInspection,
  type IUnwritableShape,
  type IUnwritableShapeRow,
  toRowShape,
} from '@stainlex/writer-kit';

import { goClientRefusalRows } from '../constants/go-client-refusal-rows.constant.js';
import {
  goMethodRefusalRows as rows,
  reOwnedRowByRow,
  toPropertyRefusal,
} from '../constants/go-method-refusal-rows.constant.js';
import { goTarget } from '../constants/go-target.constant.js';
import {
  goPhase3Owner,
  listRequestProperties,
  listResponseProperties,
  listWrittenMethods,
  listWrittenResources,
} from '../constants/go-written-scope.constant.js';
import { GoModelKind } from '../enums/go-model-kind.enum.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoModelShapeFinderParts } from '../interfaces/i-go-model-shape-finder-parts.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { IGoUnhonouredExtensionUse } from '../interfaces/i-go-unhonoured-extension-use.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';

/** The code an extension the Go writer does not honour yet raises (F2, P1). */
const notYetHonouredCode = 'Config/NotYetHonoured';

/** The extension that makes an enum or a constant a distinct type (F8, F23). */
const nominalExtension = 'x-stainless-nominal';

/** The extension that keeps a model's earlier Go name once it appears in responses (F8, F23). */
const renameResponseModelExtension = 'x-stainless-go-rename-response-model';

/**
 * Finds what the Go writer cannot write of the SDK model's declared models and types, for
 * `GoUnwritableShapeFinder` (M5b task 460, split from it as Python's `PythonModelShapeFinder` is).
 *
 * @remarks
 * - A model's shapes are its placement (`SharedFileService`) and what its surface writes of it:
 *   v2's response side and params form (task 448), v1's plain objects, string enums and unions
 *   (task 454).
 * - The two spec extensions of design §3.2's six `Config/NotYetHonoured` options are read into the
 *   SDK model and carried (D31) but not written: their effect is not stated exactly and no instance
 *   is observed (M5 design §3.2, re-owned to phase 3 by §5). Each use set off its default (`true`)
 *   raises `Config/NotYetHonoured` at Error, beside one refusal, so it is never ignored silently
 *   (P1). A nominal type is refused by the type it is (`GoTypeService`), so only the rename
 *   extension, which nothing else refuses, gets a shape of its own. The other four are config keys,
 *   which the config's unhonoured-key report raises.
 * - One refusal per cause (task 460 review, I-1): a refusal whose subject's type is nominal, or an
 *   enum or constant with a value no Go name is observed for (the digit-leading rule, Go plan
 *   correction 5), is owned by phase 3, as design §5 re-owns both (`resolveTypeRow`). Only a
 *   refusal that names the subject alone is re-owned: exactly `property <wire name>`, a refusal of
 *   the model's own type, or exactly `<location> parameter <wire name>`. A refusal that names an
 *   M5 cause (the params form, a query parameter beside a body) stays F23's. A list of enums is
 *   written on v1 since 457-E; refused for a value with no Go name, its refusal names the subject
 *   alone, so it is phase 3's through its items (`listInlineTypes`), beside its `Go/NameNotAllowed`.
 */
export class GoModelShapeFinder {
  /**
   * @param parts - the placement, type and params services it asks.
   */
  constructor(private readonly parts: IGoModelShapeFinderParts) {}

  /**
   * Lists the shapes of one declared model: its placement, then what its surface does not write.
   *
   * @param definition - a declared model Go does not exclude.
   * @param resources - the written resources.
   * @param typeContext - the SDK model and its naming.
   * @returns the shapes, each naming the model.
   */
  listModelShapes(
    definition: IModelDefinition,
    resources: readonly IGoWrittenResource[],
    typeContext: IGoTypeContext,
  ): IUnwritableShape[] {
    const origin = {
      specPointer: definition.specPointer,
      configKeyPath: null,
      subject: definition.name,
    };
    const placementProblems = this.parts.sharedFileService.listPlacementProblems(
      definition,
      resources,
      typeContext,
    );
    const typeRefusals =
      typeContext.namingContext.surface === GoSurface.v1
        ? this.listUnwrittenV1ModelParts(definition, typeContext)
        : this.listUnwrittenV2ModelParts(definition, typeContext);
    return [
      ...placementProblems.map((problem) =>
        toRowShape(rows.modelPlacement, {
          ...origin,
          description: `model ${definition.name}: ${problem}`,
        }),
      ),
      ...typeRefusals.map(({ row, reason = row.reason, userDetail }) =>
        toRowShape(
          this.resolveTypeRow(row, this.listProblemTypes(definition, row, reason), typeContext),
          { ...origin, description: `model ${definition.name}: ${reason}`, userDetail },
        ),
      ),
    ];
  }

  /**
   * Picks the registry row a refusal is built from, by the types of its subject: its row's phase 3
   * twin (`reOwnedRowByRow`; `reOwnedType` for a row with none), keeping its phrase, when one of
   * them is, or holds inline, a nominal enum or constant, or a string enum or constant with a value
   * no Go name is observed for (design §5); its own row otherwise.
   *
   * @param row - the refusal's own row.
   * @param types - the refused subject's types.
   * @param typeContext - the SDK model and its naming.
   * @returns the row.
   */
  resolveTypeRow(
    row: IUnwritableShapeRow,
    types: readonly TypeReference[],
    typeContext: IGoTypeContext,
  ): IUnwritableShapeRow {
    return types.some((type) => this.hasReOwnedCause(type, typeContext))
      ? (reOwnedRowByRow.get(row) ?? rows.reOwnedType)
      : row;
  }

  /**
   * The types a model's refusal names: its property's for `property <wire name>`, else its own type
   * (a refusal of the model's own kind). Any other refusal, the params form included, names an M5
   * cause and no type.
   */
  private listProblemTypes(
    definition: IModelDefinition,
    row: IUnwritableShapeRow,
    problem: string,
  ): TypeReference[] {
    const property = definition.properties.find(
      ({ wireName }) => problem === `property ${wireName}`,
    );
    if (property !== undefined) {
      return [property.type];
    }
    return row === rows.paramForm || definition.nonObjectType === null
      ? []
      : [definition.nonObjectType];
  }

  /** Whether a type is, or holds inline, a cause design §5 re-owns to phase 3. */
  private hasReOwnedCause(type: TypeReference, typeContext: IGoTypeContext): boolean {
    if (type.kind === TypeReferenceKind.enum) {
      return (
        type.isNominal ||
        (type.primitive === PrimitiveKind.string &&
          type.members.some(({ value }) => this.isUnnamedValue(String(value), typeContext)))
      );
    }
    if (type.kind === TypeReferenceKind.constant) {
      return (
        type.isNominal ||
        (typeof type.value === 'string' && this.isUnnamedValue(type.value, typeContext))
      );
    }
    return this.listInlineTypes(type).some((inlineType) =>
      this.hasReOwnedCause(inlineType, typeContext),
    );
  }

  /** Whether no Go name is observed for a string value on the surface (ON-50, correction 5). */
  private isUnnamedValue(value: string, typeContext: IGoTypeContext): boolean {
    return (
      this.parts.goNamingService.toEnumConstantName('', value, typeContext.namingContext) === null
    );
  }

  /**
   * Finds each use of `x-stainless-nominal` or `x-stainless-go-rename-response-model` set to `true`
   * in what Go writes: a declared model's own type and properties, and the parameters of the written
   * methods of the written resources.
   *
   * @param model - the SDK model.
   * @returns per use, in that order, its `Config/NotYetHonoured` Error; and a shape owned by phase 3
   *   for each rename use, which nothing else refuses (a nominal type is refused as its type).
   */
  findUnhonouredExtensions(model: ISdkModel): ITargetInspection {
    const definitions = model.models.filter(
      ({ excludedTargets }) => !excludedTargets.includes(goTarget),
    );
    const parameters = listWrittenResources(model.resources).flatMap(({ methods }) =>
      listWrittenMethods(methods).flatMap(({ parameters: methodParameters }) => methodParameters),
    );
    const uses: IGoUnhonouredExtensionUse[] = [
      ...definitions.flatMap((definition) => this.listModelExtensionUses(definition)),
      ...parameters
        .filter(
          ({ excludedTargets, type }) =>
            !excludedTargets.includes(goTarget) && this.hasNominalType(type),
        )
        .map(({ wireName, specPointer }) => ({
          subject: `parameter ${wireName}`,
          extension: nominalExtension,
          specPointer,
          modelName: null,
        })),
    ];
    return {
      shapes: uses
        .filter(({ extension }) => extension === renameResponseModelExtension)
        .map(({ subject, extension, specPointer, modelName }) =>
          toRowShape(goClientRefusalRows.renameResponseModel, {
            subject: modelName ?? undefined,
            description: `${subject}: ${extension}`,
            specPointer,
            configKeyPath: null,
          }),
        ),
      warnings: uses.map(({ subject, extension, specPointer }) => ({
        code: notYetHonouredCode,
        severity: DiagnosticSeverity.error,
        specPointer,
        description: `${subject}: ${extension} is not honoured yet`,
        detail: `Owner: F23, ${goPhase3Owner}.`,
      })),
    };
  }

  /** A model's own uses: the rename extension, its own nominal type, then each property's. */
  private listModelExtensionUses(definition: IModelDefinition): IGoUnhonouredExtensionUse[] {
    const subject = `model ${definition.name}`;
    const { specPointer, name: modelName } = definition;
    return [
      ...(definition.keepsGoParamsName
        ? [{ subject, extension: renameResponseModelExtension, specPointer, modelName }]
        : []),
      ...(definition.nonObjectType !== null && this.hasNominalType(definition.nonObjectType)
        ? [{ subject, extension: nominalExtension, specPointer, modelName }]
        : []),
      ...definition.properties
        .filter(
          ({ excludedTargets, type }) =>
            !excludedTargets.includes(goTarget) && this.hasNominalType(type),
        )
        .map((property) => ({
          subject: `${subject}: property ${property.wireName}`,
          extension: nominalExtension,
          specPointer: property.specPointer,
          modelName,
        })),
    ];
  }

  /** Whether a type is, or holds inline, a nominal enum or constant; a declared model is its own. */
  private hasNominalType(type: TypeReference): boolean {
    if (type.kind === TypeReferenceKind.enum || type.kind === TypeReferenceKind.constant) {
      return type.isNominal;
    }
    return this.listInlineTypes(type).some((inlineType) => this.hasNominalType(inlineType));
  }

  /** The types a type holds inline: an array's items, a union's variants, an object's properties and map values. */
  private listInlineTypes(type: TypeReference): TypeReference[] {
    if (type.kind === TypeReferenceKind.array) {
      return [type.items];
    }
    if (type.kind === TypeReferenceKind.union) {
      return type.variants.map((variant) => variant.type);
    }
    if (type.kind === TypeReferenceKind.object) {
      return [
        ...type.properties.map((property) => property.type),
        ...(type.additionalProperties === null ? [] : [type.additionalProperties]),
      ];
    }
    return [];
  }

  /**
   * What v2 cannot write of a model (task 448): its response side (`ResponseTypeService`), and the
   * params form of an object model requests use (`ParamTypeService`).
   */
  private listUnwrittenV2ModelParts(
    definition: IModelDefinition,
    typeContext: IGoTypeContext,
  ): IShapeRefusal[] {
    const { responseTypeService, paramTypeService } = this.parts;
    const isParamFormRefused =
      definition.wireUse !== ModelWireUse.response &&
      responseTypeService.toModelKind(definition, typeContext) === GoModelKind.object &&
      !paramTypeService.isWrittenParamForm(definition, typeContext);
    return [
      ...this.listUnwrittenResponseParts(definition, typeContext),
      ...(isParamFormRefused ? [{ row: rows.paramForm }] : []),
    ];
  }

  /**
   * Lists what v2 cannot write of a declared model's response side (`ResponseTypeService`'s
   * kinds; moved here from it in task 1312): anything but a plain object of written types, a string
   * enum or a written response union.
   *
   * @param definition - a declared model.
   * @param context - the SDK model and its naming.
   * @returns each part, through its refusal registry row, its reason worded for the shape's
   *   description; empty when it is written.
   */
  private listUnwrittenResponseParts(
    definition: IModelDefinition,
    context: IGoTypeContext,
  ): IShapeRefusal[] {
    const { responseTypeService } = this.parts;
    const kind = responseTypeService.toModelKind(definition, context);
    if (kind === null) {
      return [{ row: rows.modelKind }];
    }
    if (kind !== GoModelKind.object || definition.wireUse === ModelWireUse.request) {
      return [];
    }
    return listResponseProperties(definition.properties)
      .filter(
        (property) =>
          responseTypeService.toResponseFieldType(property, definition.name, context) === null,
      )
      .map(({ wireName }) => toPropertyRefusal(wireName));
  }

  /**
   * What v1 cannot write of a model: anything but a plain object of written types, a string enum,
   * or a union `V1TypeService` writes; and an object's request-only inline enums beside a response
   * form (`listParamsOnlyEnumProperties`).
   */
  private listUnwrittenV1ModelParts(
    definition: IModelDefinition,
    typeContext: IGoTypeContext,
  ): IShapeRefusal[] {
    const kind = this.parts.v1TypeService.resolveModelKind(definition, typeContext);
    if (kind === null) {
      return [
        definition.nonObjectType?.kind === TypeReferenceKind.enum
          ? {
              row: rows.v1Enum,
              reason:
                'an enum v1 does not write: not a string enum, renamed or nominal, or a value with no observed Go name (ON-50)',
            }
          : { row: rows.v1ModelKind },
      ];
    }
    if (kind !== GoModelKind.object) {
      return [];
    }
    const unwritten = this.parts.v1TypeService.listUnwrittenProperties(definition, typeContext);
    return [
      ...unwritten.map(toPropertyRefusal),
      ...this.listParamsOnlyEnumProperties(definition, typeContext)
        .filter((wireName) => !unwritten.includes(wireName))
        .map((wireName) => ({
          row: rows.paramsOnlyEnum,
          reason: `property ${wireName}: an inline enum only its params form declares`,
          userDetail: wireName,
        })),
    ];
  }

  /**
   * The request-only (`writeOnly`) properties of a model used on both sides of the wire that declare
   * an inline enum, the property's own or its list's items (`V1InlineEnumService`, 457-E fix round
   * 1). Its `<Model>Param` names the enum, but only the response struct declares a model's inline
   * enums (`V1ResourceFileService.renderObjectModel`), and the response struct leaves the property
   * out, so the SDK would not compile. No v1 pin shows a request-only property on a model of both
   * sides (a census of every `<Model>Param` of L@008aeaf, K@4b86a0d and O@f279718 against its
   * response struct finds none), so the shape is refused, never guessed.
   */
  private listParamsOnlyEnumProperties(
    definition: IModelDefinition,
    typeContext: IGoTypeContext,
  ): string[] {
    if (definition.wireUse !== ModelWireUse.both) {
      return [];
    }
    const responseProperties = listResponseProperties(definition.properties);
    return listRequestProperties(definition.properties)
      .filter(
        (property) =>
          !responseProperties.includes(property) &&
          this.parts.v1TypeService.v1InlineEnumService.listEnumNames(
            [property],
            definition.name,
            typeContext,
          ).length > 0,
      )
      .map(({ wireName }) => wireName);
  }
}
