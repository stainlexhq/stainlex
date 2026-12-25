import {
  type IMethodModel,
  type IModelDefinition,
  type IParameterModel,
  ParameterLocation,
  RequestEncoding,
} from '@stainlex/sdk-model';
import type { IShapeRefusal } from '@stainlex/writer-kit';

import { goMethodRefusalRows } from '../constants/go-method-refusal-rows.constant.js';
import { goTarget } from '../constants/go-target.constant.js';
import {
  findWholeBodyModelName,
  listRequestProperties,
  listV2BodyFields,
} from '../constants/go-written-scope.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoEmbeddedModel } from '../interfaces/i-go-embedded-model.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { GoNamingService } from './go-naming.service.js';
import type { GoTypeService } from './go-type.service.js';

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
 * - **A field of both.** One the body declares itself is the body's: Go reads the outer field, so the
 *   embedded one is not listed. One that two composed models declare is dropped by `encoding/json`
 *   without an error, so the method is refused.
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
    const ownNames = this.listOwnBodyNames(method);
    return method.paramsComposedModels.map(({ name }) => {
      const fieldName = this.goTypeService.toParamFormName(name);
      const properties = this.goTypeService.findModel(name, context)?.properties ?? [];
      return {
        typeName: this.goTypeService.qualifyModelName(fieldName, name, context),
        fieldName,
        fields: this.listFields(properties).filter(({ wireName }) => !ownNames.has(wireName)),
      };
    });
  }

  /**
   * Lists why a method's composed body cannot be written, so none of its fields is dropped: a body
   * not sent as JSON, a composed model Go does not write as an object, a field two composed models
   * declare, and a field of the body's own that takes an embedded type's name.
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
    return [
      ...method.paramsComposedModels
        .filter(({ name }) => !this.isWrittenObject(this.goTypeService.findModel(name, context)))
        .map(({ name }) =>
          this.toRefusal(
            `a body composed of the model ${name}, which Go does not write as an object`,
          ),
        ),
      ...this.listSharedFieldReasons(method, embeddedModels).map((reason) =>
        this.toRefusal(reason),
      ),
      ...method.parameters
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

  /** Describes each field two composed models declare and the body does not, by the first two. */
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
   * The wire names of the body fields the struct holds itself: not one the body declares for other
   * targets only (`x-stainless-skip`), nor a stream's switch, which the struct has no field for.
   */
  private listOwnBodyNames(method: IMethodModel): Set<string> {
    return new Set(listV2BodyFields(method).map(({ wireName }) => wireName));
  }

  /** Whether Go writes a composed model as an object; what else it cannot write, the model's own refusal says. */
  private isWrittenObject(definition: IModelDefinition | undefined): boolean {
    return definition?.nonObjectType === null && !definition.excludedTargets.includes(goTarget);
  }

  /** A model's request properties as the body fields they are sent as. */
  private listFields(properties: IModelDefinition['properties']): IParameterModel[] {
    return listRequestProperties(properties).map((property) => ({
      wireName: property.wireName,
      name: property.wireName,
      specPointer: property.specPointer,
      location: ParameterLocation.body,
      type: property.type,
      contentMediaType: null,
      isRequired: property.isRequired,
      isPositional: false,
      isSoftRequired: false,
      isClientManaged: false,
      description: property.description,
      example: property.example,
      defaultValue: null,
      isDefaultSent: false,
      paginationPurpose: property.paginationPurpose,
      deprecation: property.deprecation,
      excludedTargets: property.excludedTargets,
    }));
  }

  /** A refusal through the composed body's registry row. */
  private toRefusal(reason: string): IShapeRefusal {
    return { row: goMethodRefusalRows.bodyComposition, reason };
  }
}
