import {
  type ICasingModel,
  type IMethodModel,
  type IModelDefinition,
  type IObjectTypeReference,
  type IPropertyModel,
  type ISdkModel,
  ModelWireUse,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';

import { holdsDate } from '../constants/date-types.constant.js';
import { toNamingOverrideRefusals } from '../constants/naming-override-refusals.constant.js';
import {
  findPageItemClassName,
  findResponseAliasName,
  findResponseClassName,
} from '../constants/method-responses.constant.js';
import { pythonImports } from '../constants/python-imports.constant.js';
import { pythonTarget } from '../constants/python-target.constant.js';
import { pythonTypeRefusalRows as typeRows } from '../constants/python-type-refusal-rows.constant.js';
import { pythonMethodRefusalRows as methodRows } from '../constants/python-method-refusal-rows.constant.js';
import { PythonTypeSide } from '../enums/python-type-side.enum.js';
import type { IPythonAnnotation } from '../interfaces/i-python-annotation.js';
import type { IPythonClassHeader } from '../interfaces/i-python-class-header.js';
import type { IPythonModuleBody } from '../interfaces/i-python-module-body.js';
import type { IPythonResourceLocation } from '../interfaces/i-python-resource-location.js';
import type { IPythonTypeModule } from '../interfaces/i-python-type-module.js';
import type { IPythonTypeScope } from '../interfaces/i-python-type-scope.js';
import type { IPythonTypesContext } from '../interfaces/i-python-types-context.js';
import type { ITypesFileParts } from '../interfaces/i-types-file-parts.js';
import type { IRefusalCheck } from '../interfaces/i-refusal-check.js';

/**
 * Writes the response side of the declared models: one module per model under `types/` (or
 * `types/shared/`), and, through the same code, the params twin of a model a request sends.
 *
 * @remarks
 * The shapes are the observed ones (`wiki/03-stainless-reference/python-output-observed-v1.md`,
 * topic 5):
 * - an object model is a Pydantic class extending `BaseModel`, its inline objects classes declared
 *   before it in the same module, and `__all__` listing the model, then its inline objects
 *   (`O types/vehicles_for_agency_list_response.py:11-60@b90fe1f`);
 * - a model whose schema is not an object (an enum, a union, a scalar) is a `TypeAlias`
 *   (`A types/model.py:8@40155da`; `A types/content_block.py:22@40155da` for a discriminated union),
 *   after the classes of the inline objects it holds (`toAliasBody`, task 480);
 * - its params twin, `<name>_param.py`, is the same model as a `TypedDict` named `<Name>Param`
 *   (`A types/text_block_param.py:14@40155da`) or a `TypeAlias` (`A types/model_param.py:10@40155da`),
 *   its inline objects' statements before it, as A's twins holding one have them (their own order
 *   below the twin is UNCONFIRMED, `PythonClassService.renderNestedTypes`)
 *   (`A types/tool_param.py:15-33@40155da`, task 480; a method's params module keeps its class first),
 *   written when a request sends the model (`wireUse`): a model only requests use has the twin alone
 *   (`A types/metadata_param.py@40155da`, with no `metadata.py`);
 * - a method's list or map response is a `TypeAlias` of its inferred name in its own module, with no
 *   `from __future__` line (`H types/workspace_search_response.py:1-10@9be4f05`), task 436;
 * - a method's inline-object response is a class of its inferred name in its own module, extending
 *   the model it composes, its inline objects' classes before it, as a model's are
 *   (`O types/current_time_retrieve_response.py:3-27@b90fe1f`), task 477.
 *
 * Refused (UNCONFIRMED, so `Unsupported/NotYetWritten`): a method response alias holding an inline
 * object, which no pinned response alias shows, a recursive model, an alias model, a model composing others
 * through `allOf`, a model with a map of additional properties, a model whose `python`
 * `x-stainless-naming` override is not a writable `type_name` (`toNamingOverrideRefusals`, task 479),
 * and a model that is itself a type holding a `date` string (task 477; a date among its properties is
 * written since `PythonAnnotationService` types one). A `type_name` is applied before
 * this service sees the model (`PythonNamingOverrideService`).
 */
export class ModelFileService {
  /**
   * @param parts - the layout, naming, annotation, class and module services.
   */
  constructor(private readonly parts: ITypesFileParts) {}

  /**
   * Lists the declared models the Python writer writes, by name, the scope every reference resolves
   * in.
   *
   * @param model - the SDK model.
   * @returns the models not excluded from Python.
   */
  mapModelsByName(model: ISdkModel): ReadonlyMap<string, IModelDefinition> {
    return this.parts.pythonLayoutService.mapWrittenModels(model);
  }

  /**
   * Builds every model module: the response form of each model responses use, then the params twin
   * of each model requests use, in model order.
   *
   * @param model - the SDK model.
   * @returns the modules, unformatted and without headers.
   */
  buildModelModules(model: ISdkModel): IPythonTypeModule[] {
    const modelsByName = this.mapModelsByName(model);
    const definitions = [...modelsByName.values()];
    return [
      ...definitions
        .filter(({ wireUse }) => wireUse !== ModelWireUse.request)
        .map((definition) =>
          this.buildModelModule(
            definition,
            { modelsByName, casing: model.casing, sortsRequestFields: true },
            PythonTypeSide.model,
          ),
        ),
      ...definitions
        .filter((definition) => this.parts.pythonLayoutService.hasParamTwin(definition))
        .map((definition) =>
          this.buildModelModule(
            definition,
            {
              modelsByName,
              casing: model.casing,
              sortsRequestFields: model.sortsSchemaProperties,
            },
            PythonTypeSide.params,
          ),
        ),
    ];
  }

  /**
   * Builds the response module of every written method whose response is read as an alias
   * (`findResponseAliasName`) or a class (`findResponseClassName`), or whose page item is a class
   * (`findPageItemClassName`), in resource and method order. An
   * alias method is refused, so only its target's is built, as for the params modules.
   *
   * @param resources - the written resources.
   * @param modelsByName - the written models.
   * @param casing - the SDK model's casing, which names the modules.
   * @returns the modules, unformatted and without headers.
   */
  buildResponseModules(
    resources: readonly IPythonResourceLocation[],
    modelsByName: ReadonlyMap<string, IModelDefinition>,
    casing: ICasingModel,
  ): IPythonTypeModule[] {
    return resources.flatMap(({ resource, typesDirectory }) =>
      this.parts.pythonLayoutService
        .listWrittenMethods(resource.methods)
        .filter(({ aliasOf }) => aliasOf === null)
        .flatMap(
          (method) => this.buildResponseModule(method, typesDirectory, modelsByName, casing) ?? [],
        ),
    );
  }

  /**
   * Builds one method's response module: `<Name>: TypeAlias = <annotation>`, the annotation the
   * response side writes, or the class of an inline-object response and its inline objects'.
   *
   * @param method - the method.
   * @param typesDirectory - the `types/` package of the method's resource.
   * @param modelsByName - the written models.
   * @param casing - the SDK model's casing, which names the module.
   * @returns the module, or `null` when the response is neither an alias nor such a class.
   * @throws UnwritableSdkModelException for an alias of inline objects, a class composing a model
   *   that is no written object model, or a type the annotation service refuses.
   */
  buildResponseModule(
    method: IMethodModel,
    typesDirectory: readonly string[],
    modelsByName: ReadonlyMap<string, IModelDefinition>,
    casing: ICasingModel,
  ): IPythonTypeModule | null {
    const body = this.toResponseBody(method, {
      side: PythonTypeSide.model,
      modelsByName,
      casing,
      subject: `method ${method.name}`,
      nestedClassModule: null,
      sortsRequestFields: true,
    });
    return body === null
      ? null
      : this.parts.typesModuleService.assembleModule({
          ...body,
          modulePath: this.parts.pythonLayoutService.toMethodResponseModulePath(
            typesDirectory,
            body.exportedName,
            casing,
          ),
          hasFutureAnnotations: false,
        });
  }

  /** A method response's alias or class, or `null` when it is written as neither. */
  private toResponseBody(method: IMethodModel, scope: IPythonTypeScope): IPythonModuleBody | null {
    const { responseType } = method;
    const aliasName = findResponseAliasName(method);
    if (aliasName !== null && responseType !== null) {
      if (
        this.parts.pythonAnnotationService.listNestedDeclarations(responseType, false).length > 0
      ) {
        throw new UnwritableSdkModelException(
          pythonTarget,
          scope.subject,
          'a method response alias of inline objects',
          typeRows.inlineResponseAlias,
        );
      }
      return this.toAliasBody(responseType, aliasName, scope);
    }
    return this.toResponseClassBody(method, scope);
  }

  /**
   * An inline-object response's class (`findResponseClassName`) or an inline page item's
   * (`findPageItemClassName`), or `null` when the method has neither.
   */
  private toResponseClassBody(
    method: IMethodModel,
    scope: IPythonTypeScope,
  ): IPythonModuleBody | null {
    const className = findResponseClassName(method) ?? findPageItemClassName(method);
    const classType = method.pagination?.itemType ?? method.responseType;
    if (className === null || classType?.kind !== TypeReferenceKind.object) {
      return null;
    }
    const base = this.toResponseClassBase(classType, scope);
    return this.toClassBody(
      classType.properties,
      { name: className, base, description: classType.description },
      scope,
    );
  }

  /**
   * What an inline-object response's class extends: the one model it composes, imported from its
   * module (`O types/current_time_retrieve_response.py:9,26@b90fe1f`), else `BaseModel`
   * (`H types/workspaces/peer_chat_response.py:8@9be4f05`; `A types/beta/skill_create_response.py:10@40155da`
   * corroborates).
   *
   * @throws UnwritableSdkModelException for a composed model that is no written object model, which
   *   no class can extend (UNCONFIRMED: no pinned SDK composes one into a response).
   */
  private toResponseClassBase(
    responseType: IObjectTypeReference,
    scope: IPythonTypeScope,
  ): IPythonAnnotation {
    const [composed] = responseType.composedModels;
    if (composed === undefined) {
      return this.parts.pythonClassService.toDefaultBase(scope);
    }
    if (scope.modelsByName.get(composed.name)?.nonObjectType !== null) {
      throw new UnwritableSdkModelException(
        pythonTarget,
        scope.subject,
        `a response composing ${composed.name}, which is no written object model`,
        typeRows.responseComposition,
      );
    }
    return this.parts.pythonAnnotationService.toAnnotation(composed, scope);
  }

  /**
   * Builds one side of one model's module.
   *
   * @param definition - the model.
   * @param context - the written models, the casing, which names the module and those it imports,
   *   and whether the params twin sorts its fields by name (`sortsSchemaProperties`; the response
   *   form does not read it).
   * @param side - the response form or the params twin.
   * @returns the module.
   * @throws UnwritableSdkModelException for a shape the writer does not write yet.
   */
  buildModelModule(
    definition: IModelDefinition,
    { modelsByName, casing, sortsRequestFields }: IPythonTypesContext,
    side: PythonTypeSide,
  ): IPythonTypeModule {
    const scope: IPythonTypeScope = {
      side,
      modelsByName,
      casing,
      subject: `model ${definition.name}`,
      nestedClassModule: null,
      sortsRequestFields,
    };
    this.assertWritable(definition, scope);
    if (this.isRecursive(definition, modelsByName)) {
      throw new UnwritableSdkModelException(
        pythonTarget,
        scope.subject,
        'a recursive model',
        typeRows.recursiveModel,
      );
    }
    const isModelSide = side === PythonTypeSide.model;
    const modulePath = isModelSide
      ? this.parts.pythonLayoutService.toModelModulePath(definition, casing)
      : this.parts.pythonLayoutService.toParamTwinModulePath(definition, casing);
    const name = isModelSide
      ? definition.name
      : this.parts.pythonLayoutService.toParamTwinTypeName(definition);
    const body =
      definition.nonObjectType === null
        ? this.toClassBody(
            definition.properties,
            {
              name,
              base: this.parts.pythonClassService.toDefaultBase(scope),
              description: definition.description,
            },
            scope,
          )
        : this.toAliasBody(definition.nonObjectType, name, scope);
    return this.parts.typesModuleService.assembleModule({
      ...body,
      modulePath,
      hasFutureAnnotations: !isModelSide,
    });
  }

  /**
   * An object model or response, or a model's params twin: its inline objects' classes, then its
   * own, extending `base` (see the class remarks for the twin's order). The class docstring is the
   * model's or response object's description, a model's on both sides (`A types/direct_caller.py:11@40155da`,
   * `A types/direct_caller_param.py:11@40155da`).
   */
  private toClassBody(
    properties: readonly IPropertyModel[],
    header: IPythonClassHeader,
    ownerScope: IPythonTypeScope,
  ): IPythonModuleBody {
    const fields = this.parts.pythonClassService.toFields(properties, ownerScope.side);
    const scope = this.parts.pythonClassService.toModuleScope(
      fields.map(({ type }) => type),
      ownerScope,
      fields.map(({ name }) => name),
    );
    const nested = this.parts.pythonClassService.renderNestedClasses(fields, scope);
    const root = this.parts.pythonClassService.renderClass(header, fields, scope);
    return {
      exportedName: header.name,
      publicNames: [header.name, ...nested.names],
      blocks: [...nested.blocks, root],
    };
  }

  /**
   * A model that is not an object: `<Name>: TypeAlias = <annotation>`, after the classes of the
   * inline objects it holds, which `__all__` lists after it (task 480). A `TypeAlias` is evaluated
   * at import, so its classes come first on both sides
   * (`P types/realtime/realtime_audio_formats.py:9-36@5e36cd3`, `…_param.py:8-35@5e36cd3`; A aliases
   * declared models only, `A types/content_block.py:20-38@40155da`). With no inline object it is the
   * alias alone. How a class nested deeper than a variant is ordered is UNCONFIRMED: the order of an
   * object model's or a params type's classes is kept.
   */
  private toAliasBody(
    nonObjectType: TypeReference,
    name: string,
    ownerScope: IPythonTypeScope,
  ): IPythonModuleBody {
    const scope = this.parts.pythonClassService.toModuleScope([nonObjectType], ownerScope);
    const annotation = this.parts.pythonAnnotationService.toAnnotation(nonObjectType, scope);
    const nested = this.parts.pythonClassService.renderNestedTypes([nonObjectType], scope);
    return {
      exportedName: name,
      publicNames: [name, ...nested.names],
      blocks: [
        ...nested.blocks,
        {
          lines: [`${name}: TypeAlias = ${annotation.text}`],
          imports: [pythonImports.typeAlias, ...annotation.imports],
        },
      ],
    };
  }

  /**
   * Says whether a model reaches itself through the models it names: a model module imports each
   * model it names at load time, so a cycle would be a circular or self import. How Stainless
   * writes one (forward references, a shared module) is UNCONFIRMED, so it is refused.
   */
  private isRecursive(
    definition: IModelDefinition,
    modelsByName: ReadonlyMap<string, IModelDefinition>,
  ): boolean {
    const visitedNames = new Set<string>();
    const pendingNames = this.listReferencedModelNames(definition);
    for (let name = pendingNames.pop(); name !== undefined; name = pendingNames.pop()) {
      if (name === definition.name) {
        return true;
      }
      const referenced = modelsByName.get(name);
      if (!visitedNames.has(name) && referenced !== undefined) {
        visitedNames.add(name);
        pendingNames.push(...this.listReferencedModelNames(referenced));
      }
    }
    return false;
  }

  /** A model's own types: its Python properties' types, or the type it is when not an object. */
  private listOwnTypes(definition: IModelDefinition): TypeReference[] {
    return [
      ...definition.properties
        .filter(({ excludedTargets }) => !excludedTargets.includes(pythonTarget))
        .map((property) => property.type),
      ...(definition.nonObjectType === null ? [] : [definition.nonObjectType]),
    ];
  }

  /** The declared models a model's own type names directly. */
  private listReferencedModelNames(definition: IModelDefinition): string[] {
    return this.listOwnTypes(definition).flatMap((type) =>
      this.parts.pythonAnnotationService.listReferencedModelNames(type),
    );
  }

  /** Refuses the model shapes no observed SDK shows. */
  private assertWritable(definition: IModelDefinition, scope: IPythonTypeScope): void {
    const refusals: readonly IRefusalCheck[] = [
      { isRefused: definition.aliasOf !== null, row: methodRows.alias },
      {
        isRefused: definition.composedModels.length > 0 || definition.unmergedTypes.length > 0,
        row: typeRows.composition,
      },
      { isRefused: definition.additionalProperties !== null, row: typeRows.additionalProperties },
      ...toNamingOverrideRefusals(definition),
      {
        isRefused: definition.nonObjectType !== null && holdsDate(definition.nonObjectType),
        row: typeRows.dateFormat,
      },
    ];
    const refusal = refusals.find(({ isRefused }) => isRefused);
    if (refusal !== undefined) {
      const { row, reason = row.reason } = refusal;
      throw new UnwritableSdkModelException(pythonTarget, scope.subject, reason, row);
    }
  }
}
