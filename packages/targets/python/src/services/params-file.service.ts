import {
  type IMethodModel,
  type IParameterModel,
  ParameterLocation,
  PrimitiveKind,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';

import { pythonImports } from '../constants/python-imports.constant.js';
import { pythonTarget } from '../constants/python-target.constant.js';
import { PythonTypeSide } from '../enums/python-type-side.enum.js';
import { pythonMethodRefusalRows as methodRows } from '../constants/python-method-refusal-rows.constant.js';
import {
  findWholeBodyParameter,
  isRawUploadBody,
  isWrittenWholeBody,
} from '../constants/whole-body.constant.js';
import type { IPythonField } from '../interfaces/i-python-field.js';
import type { IPythonModuleBody } from '../interfaces/i-python-module-body.js';
import type { IPythonResourceLocation } from '../interfaces/i-python-resource-location.js';
import type { IPythonTypeModule } from '../interfaces/i-python-type-module.js';
import type { IPythonTypeScope } from '../interfaces/i-python-type-scope.js';
import type { IPythonTypesContext } from '../interfaces/i-python-types-context.js';
import type { ITypesFileParts } from '../interfaces/i-types-file-parts.js';
import type { IRefusalCheck } from '../interfaces/i-refusal-check.js';

/**
 * Writes a method's params module, `types/<resource>_<method>_params.py`: one `TypedDict` of the
 * params a caller passes by keyword, or, for a method a param switches to streaming, the four-part
 * split.
 *
 * @remarks
 * The shapes are the observed ones (`wiki/03-stainless-reference/python-output-observed-v1.md`,
 * topic 5; the field forms are `PythonClassService`'s):
 * - the params are every query, header and body param that is not positional and not sent by the
 *   client itself, a header param among them under its alias
 *   (`A types/completion_create_params.py:100@40155da`);
 * - the class comes first, then the classes of its inline objects
 *   (`I types/reranking_create_params.py:10-69@12b6674`), all in `__all__`;
 * - the streaming split (`A types/completion_create_params.py:26-136@40155da`, the same shape at
 *   `A types/message_create_params.py:22-333@40155da`): `<Name>Base` holds every param but the
 *   discriminator; `<Name>NonStreaming(<Name>Base, total=False)` adds it as `Literal[False]`;
 *   `<Name>Streaming(<Name>Base)` adds it as `Required[Literal[True]]`; and
 *   `<Name> = Union[<Name>NonStreaming, <Name>Streaming]` closes the module, left out of `__all__`.
 *
 * A body sent whole is the one field `body: Required[...]`, typed from its schema and documented by
 * its description (`H types/workspaces/sessions/peer_add_params.py:13-17`,
 * `peer_remove_params.py:13-17@9be4f05`; task 1324).
 *
 * Refused (UNCONFIRMED, so `Unsupported/NotYetWritten`): a body sent whole other than a map or an
 * array in the params object (`isWrittenWholeBody`), a body composing
 * declared models, a body spread over its variants, a soft-required or cookie param, a
 * `params_type_name` that differs from the params type, and a discriminator that is not a boolean
 * or that Python casing renames.
 */
export class ParamsFileService {
  /**
   * @param parts - the layout, naming, annotation, class and module services.
   */
  constructor(private readonly parts: ITypesFileParts) {}

  /**
   * Builds the params module of every written method that has one
   * (`PythonLayoutService.findParamsTypeName`), in resource and method order. An alias method shares
   * its target's params type, so only the target's is built.
   *
   * @param resources - the written resources.
   * @param context - the written models, the casing, which names the modules, and whether each
   *   class sorts its fields by name (`sortsSchemaProperties`).
   * @returns the modules, unformatted and without headers.
   */
  buildParamsModules(
    resources: readonly IPythonResourceLocation[],
    context: IPythonTypesContext,
  ): IPythonTypeModule[] {
    return resources.flatMap(({ resource, typesDirectory }) =>
      this.parts.pythonLayoutService
        .listWrittenMethods(resource.methods)
        .filter(
          (method) =>
            this.parts.pythonLayoutService.findParamsTypeName(method, context.modelsByName) !==
              null && method.aliasOf === null,
        )
        .map((method) => this.buildParamsModule(method, typesDirectory, context)),
    );
  }

  /**
   * Builds one method's params module.
   *
   * @param method - a method with a params type.
   * @param typesDirectory - the `types/` package of the method's resource.
   * @param context - the written models, the casing, which names the module and those it imports,
   *   and whether each class sorts its fields by name (`sortsSchemaProperties`).
   * @returns the module.
   * @throws UnwritableSdkModelException for a shape the writer does not write yet.
   */
  buildParamsModule(
    method: IMethodModel,
    typesDirectory: readonly string[],
    { modelsByName, casing, sortsRequestFields }: IPythonTypesContext,
  ): IPythonTypeModule {
    const scope: IPythonTypeScope = {
      side: PythonTypeSide.params,
      modelsByName,
      casing,
      subject: `method ${method.name}`,
      nestedClassModule: null,
      sortsRequestFields,
    };
    const typeName = this.requireParamsTypeName(method, scope);
    const fields = this.parts.pythonLayoutService
      .listWrittenParameters(method)
      .filter((parameter) => this.isParamsField(parameter, scope))
      .map(({ name, wireName, type, isRequired, location, description }) => ({
        name,
        wireName,
        type,
        isRequired,
        location,
        description,
      }));
    const discriminator = method.streaming?.paramDiscriminator ?? null;
    const moduleScope = this.parts.pythonClassService.toModuleScope(
      fields.map(({ type }) => type),
      scope,
    );
    const body =
      discriminator === null
        ? this.toPlainBody(typeName, fields, moduleScope)
        : this.toStreamingBody(typeName, discriminator, fields, moduleScope);
    return this.parts.typesModuleService.assembleModule({
      ...body,
      modulePath: this.parts.pythonLayoutService.toMethodParamsModulePath(
        typesDirectory,
        typeName,
        casing,
      ),
      hasFutureAnnotations: true,
    });
  }

  /** One `TypedDict`, then its inline objects' classes. */
  private toPlainBody(
    typeName: string,
    fields: readonly IPythonField[],
    scope: IPythonTypeScope,
  ): IPythonModuleBody {
    const { pythonClassService } = this.parts;
    const nested = pythonClassService.renderNestedClasses(fields, scope);
    const root = pythonClassService.renderClass(
      { name: typeName, base: pythonClassService.toDefaultBase(scope), description: null },
      fields,
      scope,
    );
    return {
      exportedName: typeName,
      publicNames: [typeName, ...nested.names],
      blocks: [root, ...nested.blocks],
    };
  }

  /** The four-part streaming split (see the class remarks). */
  private toStreamingBody(
    typeName: string,
    discriminator: string,
    fields: readonly IPythonField[],
    scope: IPythonTypeScope,
  ): IPythonModuleBody {
    const { pythonClassService, pythonNamingService } = this.parts;
    const names = pythonNamingService.toStreamingSplitNames(typeName);
    const memberName = this.requireDiscriminatorName(discriminator, fields, scope);
    const baseFields = fields.filter(({ name }) => name !== discriminator);
    const discriminatorDocstring = pythonClassService.renderFieldDocstringLines(
      fields.find(({ name }) => name === discriminator)?.description ?? null,
    );
    const nested = pythonClassService.renderNestedClasses(baseFields, scope);
    const { literal, required, union } = pythonImports;
    return {
      exportedName: names.union,
      publicNames: [names.base, ...nested.names, names.nonStreaming, names.streaming],
      blocks: [
        pythonClassService.renderClass(
          { name: names.base, base: pythonClassService.toDefaultBase(scope), description: null },
          baseFields,
          scope,
        ),
        ...nested.blocks,
        {
          lines: [
            `class ${names.nonStreaming}(${names.base}, total=False):`,
            `    ${memberName}: Literal[False]`,
            ...discriminatorDocstring,
          ],
          imports: [literal],
        },
        {
          lines: [
            `class ${names.streaming}(${names.base}):`,
            `    ${memberName}: Required[Literal[True]]`,
            ...discriminatorDocstring,
          ],
          imports: [literal, required],
        },
        {
          lines: [`${names.union} = Union[${names.nonStreaming}, ${names.streaming}]`],
          imports: [union],
        },
      ],
    };
  }

  /**
   * The streaming discriminator's Python name.
   *
   * @throws UnwritableSdkModelException when it is not a boolean param, or Python casing renames it.
   */
  private requireDiscriminatorName(
    discriminator: string,
    fields: readonly IPythonField[],
    scope: IPythonTypeScope,
  ): string {
    const field = fields.find(({ name }) => name === discriminator);
    const isBoolean =
      field?.type.kind === TypeReferenceKind.primitive &&
      field.type.primitive === PrimitiveKind.boolean;
    const memberName = this.parts.pythonNamingService.toMemberName(discriminator);
    if (!isBoolean || memberName !== field.wireName) {
      throw new UnwritableSdkModelException(
        pythonTarget,
        scope.subject,
        `a streaming discriminator ${discriminator} that is no boolean param under its own name`,
        methodRows.streamingDiscriminator,
      );
    }
    return memberName;
  }

  /**
   * The params type's name.
   *
   * @throws UnwritableSdkModelException for a params shape the writer does not write yet.
   */
  private requireParamsTypeName(method: IMethodModel, scope: IPythonTypeScope): string {
    const baseName = method.streaming?.paramsBaseName ?? method.paramsTypeName;
    const refusals: readonly IRefusalCheck[] = [
      { isRefused: method.paramsTypeName === null, row: methodRows.noParamsType },
      { isRefused: this.isUnwrittenWholeBody(method), row: methodRows.bodySentWhole },
      {
        isRefused: method.paramsComposedModels.length > 0,
        row: methodRows.bodyComposition,
      },
      { isRefused: method.isBodySpread, row: methodRows.bodySpread },
      {
        isRefused: baseName !== method.paramsTypeName,
        row: methodRows.paramsTypeName,
      },
    ];
    const { row } = refusals.find(({ isRefused }) => isRefused) ?? { row: null };
    if (row !== null || method.paramsTypeName === null) {
      const refusedRow = row ?? methodRows.noParamsType;
      throw new UnwritableSdkModelException(
        pythonTarget,
        scope.subject,
        refusedRow.reason,
        refusedRow,
      );
    }
    return method.paramsTypeName;
  }

  /**
   * Whether the method sends a body whole in a shape the writer does not write: neither a keyword
   * body (`isWrittenWholeBody`) nor a raw upload the upload writer sends (`isRawUploadBody`).
   */
  private isUnwrittenWholeBody(method: IMethodModel): boolean {
    const wholeBody = findWholeBodyParameter(method, method.parameters);
    return (
      wholeBody !== null && !isWrittenWholeBody(wholeBody) && !isRawUploadBody(method, wholeBody)
    );
  }

  /**
   * Says whether a param is a field of the params type: not positional, not sent by the client, not
   * excluded from Python.
   *
   * @throws UnwritableSdkModelException for a soft-required or cookie param.
   */
  private isParamsField(parameter: IParameterModel, scope: IPythonTypeScope): boolean {
    const isField =
      !parameter.isPositional &&
      !parameter.isClientManaged &&
      !parameter.excludedTargets.includes(pythonTarget);
    if (isField && (parameter.isSoftRequired || parameter.location === ParameterLocation.cookie)) {
      throw new UnwritableSdkModelException(
        pythonTarget,
        scope.subject,
        `param ${parameter.wireName}: soft-required, or a cookie`,
        methodRows.softRequiredOrCookieParam,
      );
    }
    return isField;
  }
}
