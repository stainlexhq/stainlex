import { type IMethodModel, type IModelDefinition, RequestEncoding } from '@stainlex/sdk-model';
import type { IShapeRefusal } from '@stainlex/writer-kit';

import { hasSameType, toBodyFields } from '../constants/go-composed-body.constant.js';
import { goMethodRefusalRows } from '../constants/go-method-refusal-rows.constant.js';
import { goTarget } from '../constants/go-target.constant.js';
import {
  findWholeBodyModelName,
  listParamsFields,
  listV1ParamsFields,
  listV2BodyFields,
} from '../constants/go-written-scope.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoEmbeddedModel } from '../interfaces/i-go-embedded-model.js';
import type { IGoParamsStruct } from '../interfaces/i-go-params-struct.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { GoNamingService } from './go-naming.service.js';
import type { GoTypeService } from './go-type.service.js';

/** The doc of a v2 params struct that embeds a params form. */
const embeddingDocLines: readonly string[] = [
  '// Set extra fields on this struct: those set on a struct it embeds are not sent.',
];

/**
 * Writes the declared models a method's JSON body composes with `allOf`
 * (`IMethodModel.paramsComposedModels`) into its params struct, on both surfaces (M8 task 735): each
 * one's params form is embedded, after the struct's own fields.
 *
 * @remarks
 * - **The shape.** The pins embed a composed model on the request side. On v1 `SpendVelocityFiltersParam`
 *   ends with `VelocityLimitFiltersParam` after its own fields (L:authrulev2.go:6971-6981@0.116.0). On v2
 *   a request body's struct embeds `AppParam` (GG:fastedge/app.go:523-533@b5bb6af9).
 * - **UNCONFIRMED:** the embedding in the method's own `<Resource><Method>Params`. No pin shows a body
 *   that composes a model beside own fields; GG's one composed body has none, and is held in a
 *   `Body` field. Stainlex embeds directly in both cases, so the caller has one struct fewer to name.
 * - **A field declared twice** would be shadowed or dropped without an error, so no struct holds one. One
 *   the body redeclares alike is written once, in the struct itself (`mergeRedeclaredFields`); one it
 *   redeclares with another type, or that two composed models declare, is refused.
 */
export class GoComposedBodyService {
  /**
   * @param goTypeService - names a model's params form, and finds its definition.
   * @param goNamingService - names the body's own fields.
   */
  constructor(
    private readonly goTypeService: GoTypeService,
    private readonly goNamingService: GoNamingService,
  ) {}

  /**
   * Lists the models a method's params struct embeds.
   *
   * @param method - a written method.
   * @param context - the SDK model and its naming.
   * @returns the models, in `allOf` order; none for a body v2 holds whole (`findWholeBodyModelName`),
   *   whose own model carries them.
   */
  listEmbeddedModels(method: IMethodModel, context: IGoTypeContext): IGoEmbeddedModel[] {
    const isHeldWhole =
      context.namingContext.surface === GoSurface.v2 && findWholeBodyModelName(method) !== null;
    if (isHeldWhole) {
      return [];
    }
    return method.paramsComposedModels.map(({ name }) => {
      const fieldName = this.goTypeService.toParamFormName(name, context);
      const definition = this.goTypeService.findModel(name, context);
      return {
        definition,
        typeName: this.goTypeService.qualifyModelName(fieldName, name, context),
        fieldName,
        fields: toBodyFields(definition?.properties ?? []),
      };
    });
  }

  /**
   * The parts of a method's params struct that its composed models give: the types it embeds, and on
   * v2 the doc that says where extra fields go, since `SetExtraFields` on an embedded struct compiles
   * and sends nothing (GG's form has the same limit).
   *
   * @param method - a written method.
   * @param context - the SDK model and its naming.
   * @returns the embedded types as the struct spells them, and its doc lines.
   */
  toStructParts(
    method: IMethodModel,
    context: IGoTypeContext,
  ): Pick<IGoParamsStruct, 'docLines' | 'embeddedTypeNames'> {
    const embeddedTypeNames = this.listEmbeddedModels(method, context).map(
      ({ typeName }) => typeName,
    );
    return { embeddedTypeNames, docLines: embeddedTypeNames.length > 0 ? embeddingDocLines : [] };
  }

  /**
   * Lists why a method's composed body cannot be written, so none of its fields is dropped: a body
   * not sent as JSON, a composed model Go does not write as an object, a field two composed models
   * declare, one the body redeclares with another type, and one that takes an embedded type's name.
   *
   * @param method - a written method.
   * @param context - the SDK model and its naming.
   * @returns the refusals; none for a body that composes no model.
   */
  listRefusals(method: IMethodModel, context: IGoTypeContext): IShapeRefusal[] {
    const embeddedModels = this.listEmbeddedModels(method, context);
    if (embeddedModels.length === 0) {
      return [];
    }
    if (method.requestEncoding !== RequestEncoding.json) {
      return [this.toRefusal('a body composed with allOf that is not sent as JSON')];
    }
    const isV1 = context.namingContext.surface === GoSurface.v1;
    const structFields = isV1 ? listV1ParamsFields(method) : listParamsFields(method);
    return [
      ...method.paramsComposedModels
        .filter(({ name }) => !this.isWrittenObject(this.goTypeService.findModel(name, context)))
        .map(({ name }) =>
          this.toRefusal(
            `a body composed of the model ${name}, which Go does not write as an object`,
          ),
        ),
      ...[
        ...this.listSharedFieldReasons(method, embeddedModels),
        ...this.listRedeclaredFieldReasons(method, embeddedModels),
      ].map((reason) => this.toRefusal(reason)),
      ...structFields
        .filter(({ name }) =>
          embeddedModels.some(
            ({ fieldName }) =>
              fieldName === this.goNamingService.toExportedName(name, context.namingContext),
          ),
        )
        .map(({ wireName }) =>
          this.toRefusal(`a field ${wireName} that takes the name of a composed model's type`),
        ),
    ];
  }

  /** Describes each field two composed models declare. */
  private listSharedFieldReasons(
    method: IMethodModel,
    embeddedModels: readonly IGoEmbeddedModel[],
  ): string[] {
    const modelNamesByField = new Map<string, string[]>();
    embeddedModels.forEach(({ fields }, index) => {
      const modelName = method.paramsComposedModels[index]?.name ?? '';
      for (const { wireName } of fields) {
        modelNamesByField.set(wireName, [...(modelNamesByField.get(wireName) ?? []), modelName]);
      }
    });
    return [...modelNamesByField]
      .filter(([, modelNames]) => modelNames.length > 1)
      .map(
        ([wireName, modelNames]) =>
          `a body whose composed models ${modelNames.join(' and ')} both declare ${wireName}`,
      );
  }

  /**
   * Describes each field the struct holds itself that a composed model declares with another type; one
   * declared alike is merged before (`mergeRedeclaredFields`).
   */
  private listRedeclaredFieldReasons(
    method: IMethodModel,
    embeddedModels: readonly IGoEmbeddedModel[],
  ): string[] {
    const ownFields = listV2BodyFields(method);
    return embeddedModels.flatMap(({ fields }, index) =>
      fields
        .filter((field) =>
          ownFields.some((own) => own.wireName === field.wireName && !hasSameType(own, field)),
        )
        .map(
          ({ wireName }) =>
            `a body that declares ${wireName} with another type than its composed model ${method.paramsComposedModels[index]?.name ?? ''}`,
        ),
    );
  }

  /** Whether Go writes a composed model as an object; what else it cannot write, the model's own refusal says. */
  private isWrittenObject(definition: IModelDefinition | undefined): boolean {
    return definition?.nonObjectType === null && !definition.excludedTargets.includes(goTarget);
  }

  /** A refusal through the composed body's registry row. */
  private toRefusal(reason: string): IShapeRefusal {
    return { row: goMethodRefusalRows.bodyComposition, reason };
  }
}
