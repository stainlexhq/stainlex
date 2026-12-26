import {
  type IMethodModel,
  type IParameterModel,
  ParameterLocation,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { TestValueKind, UnwritableSdkModelException } from '@stainlex/writer-kit';

import { settleParamsFields } from '../constants/go-clashing-params.constant.js';
import { noResponseResult } from '../constants/go-method-result.constant.js';
import { orderParamsFieldsHeadersLast } from '../constants/go-params-methods.constant.js';
import { toMethodScope } from '../constants/go-params-scope.constant.js';
import {
  toFormOwner,
  toWholeBodyField,
  withRequestForms,
} from '../constants/go-sample-owner.constant.js';
import { findRawBody } from '../constants/go-raw-content.constant.js';
import { isStreamOnly } from '../constants/go-streaming.constant.js';
import { goTarget, resolveGoClientName } from '../constants/go-target.constant.js';
import {
  renderCallFieldLines,
  renderParamsArgumentLines,
} from '../constants/go-test-call-lines.constant.js';
import {
  findWholeBody,
  findWholeBodyModelName,
  hasParamsStruct,
  listParamsFields,
  listPathArguments,
  listPathFields,
  listTestedParamsFields,
  listV1ParamsFields,
} from '../constants/go-written-scope.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoCallValues } from '../interfaces/i-go-call-values.js';
import type { IGoSampleOwner } from '../interfaces/i-go-sample-owner.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoTestArgument } from '../interfaces/i-go-test-argument.js';
import type { IGoTestCall } from '../interfaces/i-go-test-call.js';
import type { IGoTestCallParts } from '../interfaces/i-go-test-call-parts.js';
import type { IGoTestFieldArgument } from '../interfaces/i-go-test-field-argument.js';
import type { IGoTestOmission } from '../interfaces/i-go-test-omission.js';
import type { IGoTestOmissions } from '../interfaces/i-go-test-omissions.js';
import type { IGoTestValueSource } from '../interfaces/i-go-test-value-source.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';
import { GoSampleValueService } from './go-sample-value.service.js';
import { exampleFile, GoTestValueService, toNotWrittenReason } from './go-test-value.service.js';

/**
 * Writes the call a generated Go test makes (M5b task 466): the method, its path arguments, its raw body
 * and its params struct, each value written as the surface takes it, from a value source.
 *
 * @remarks
 * - **Values.** Only a field of an untagged scalar type gets a value: v1 sets it through `F`, an
 *   integer as `int64(n)` and a number with six decimals (`O:searchforroute_test.go:29-30@f279718`,
 *   `O:arrivalsanddeparturesforlocation_test.go:29`); v2 writes a required, non-nullable one bare and any other through
 *   its `param.Opt` helper (H:instance_test.go:31-35@8dd4897, A:message_test.go:123@80df704).
 *   A v2 file and raw body are A's and H's example reader. Every other field (an enum, an object, a
 *   list, a union, a tagged format) is left out of the test with optional params, or, when required,
 *   skips the test; either is `Test/ValueOmitted`. A sample writes those too (`GoSampleValueService`).
 * - **Fields** follow the struct's order: v2's path fields first, then each surface's rule
 *   (`orderParamsFieldsHeadersLast`). A v2 constant field is left unset: the SDK sends it.
 * - **Layout.** A call with path arguments and a params struct puts each argument on its own line
 *   (H:instance_test.go:152-157@8dd4897, O:arrivalanddeparture_test.go:28-38@f279718); any other call
 *   is one line, the struct's fields aligned as gofmt aligns them.
 */
export class GoTestCallService {
  /** Writes each value, or says why it is not written. */
  private readonly goTestValueService: GoTestValueService;

  /** Writes a sample's value of any other shape. */
  private readonly goSampleValueService: GoSampleValueService;

  /**
   * @param parts - the naming, type and renderer services.
   */
  constructor(private readonly parts: IGoTestCallParts) {
    this.goTestValueService = new GoTestValueService(parts.goTypeService);
    this.goSampleValueService = new GoSampleValueService(parts);
  }

  /**
   * Writes a method's call from a value source. A README or a snippet names the SDK model's own
   * method, so its params fields are settled here too (`settleParamsFields`).
   *
   * @param resource - the written resource that holds the method.
   * @param modelMethod - a written method.
   * @param context - the SDK.
   * @param source - where the values come from, and whether optional fields are filled.
   * @returns the call, with what it leaves out.
   */
  buildCall(
    resource: IGoWrittenResource,
    modelMethod: IMethodModel,
    context: IGoSdkContext,
    source: IGoTestValueSource,
  ): IGoTestCall {
    const { namingContext, packageName } = context;
    const method = settleParamsFields(modelMethod, context, this.parts.goNamingService);
    const omissions: IGoTestOmissions = { leftOut: [], blocking: [], unfilledArguments: [] };
    const positionalArguments = this.buildPositionalArguments(method, context, source, omissions);
    const rawBody = findRawBody(method);
    const typeName = this.parts.goNamingService.toParamsTypeName(
      resource.resourcePath,
      method.name,
      namingContext,
    );
    const owner = { enumOwnerName: typeName, scope: toMethodScope(method, typeName) };
    const fieldArguments = this.listFields(method, context, { owner, source, omissions });
    const embeddedFields = this.parts.goTypeService.goComposedBodyService
      .listEmbeddedModels(method, context)
      .map(({ definition, fieldName, fields }) => ({
        fieldName,
        fieldArguments: this.toFieldArguments(
          orderParamsFieldsHeadersLast(
            fields.filter(({ type }) => type.kind !== TypeReferenceKind.constant),
            context.model.sortsSchemaProperties,
          ),
          context,
          { owner: definition === undefined ? owner : toFormOwner(definition), source, omissions },
        ),
      }))
      .filter((embedded) => embedded.fieldArguments.length > 0);
    const servicePath = resource.resourcePath
      .map((name) => this.parts.goNamingService.toExportedName(name, namingContext))
      .join('.');
    return {
      callee: `client.${servicePath}.${this.parts.goNamingService.toMethodName(method.name, namingContext)}`,
      positionalArguments: [
        ...positionalArguments,
        ...(rawBody === null ? [] : [exampleFile.expression]),
      ],
      paramsType: hasParamsStruct(method, namingContext.surface)
        ? `${packageName}.${typeName}`
        : null,
      fieldRows: this.toFieldRows(fieldArguments),
      embeddedStructs: embeddedFields.map((embedded) => ({
        name: embedded.fieldName,
        typeName: `${packageName}.${embedded.fieldName}`,
        fieldRows: this.toFieldRows(embedded.fieldArguments),
      })),
      imports: [
        ...new Set([
          ...(rawBody === null ? [] : exampleFile.imports),
          ...[fieldArguments, ...embeddedFields.map((embedded) => embedded.fieldArguments)]
            .flat()
            .flatMap(({ imports }) => imports),
        ]),
      ],
      hasResult:
        isStreamOnly(method) ||
        this.parts.goServiceRenderer.toMethodResult(method, context) !== noResponseResult,
      ...omissions,
    };
  }

  /**
   * Names the client's constructor, qualified by the root package: `New<Client>`, which
   * `options.client_name` renames (task 460).
   *
   * @param context - the SDK.
   * @returns for example `acme.NewClient`.
   */
  toClientConstructor(context: IGoSdkContext): string {
    return `${context.packageName}.New${resolveGoClientName(context.model.goTarget)}`;
  }

  /**
   * Writes the credential options every test client sets: each option set in a test client, valued
   * `My <Capital Words>` (`option.WithAPIKey("My API Key")`, O:stop_test.go:26@f279718).
   *
   * @param context - the SDK.
   * @returns each option as a whole argument, with its comma.
   */
  listOptionArguments(context: IGoSdkContext): string[] {
    const { goNamingService } = this.parts;
    return context.model.client.options
      .filter(({ isSetInTestClient }) => isSetInTestClient)
      .map(
        (option) =>
          `option.${goNamingService.toOptionFunctionName(option, context.namingContext)}("My ${goNamingService.toTitleWords(option.name, context.namingContext)}"),`,
      );
  }

  /**
   * Lays out a call as a statement.
   *
   * @param call - the call.
   * @param prefix - what it is assigned to, for example `_, err := `.
   * @param contextExpression - the context it takes, for example `context.TODO()`.
   * @param indent - the indent of its first line.
   * @returns its lines.
   * @throws UnwritableSdkModelException for a call with an unfilled path argument, which no caller
   *   writes (a missed check).
   */
  renderCallLines(
    call: IGoTestCall,
    prefix: string,
    contextExpression: string,
    indent: string,
  ): string[] {
    if (call.unfilledArguments.length > 0) {
      throw new UnwritableSdkModelException(
        goTarget,
        `the test call of ${call.callee}`,
        'a path argument with no value, whose test the writer leaves out first',
      );
    }
    const head = `${indent}${prefix}${call.callee}(`;
    const leading = [contextExpression, ...call.positionalArguments];
    if (call.paramsType === null) {
      return [`${head}${leading.join(', ')})`];
    }
    if (call.positionalArguments.length === 0) {
      const fieldLines = renderCallFieldLines(call, `${indent}\t`, this.parts.goSourceService);
      return fieldLines.length === 0
        ? [`${head}${contextExpression}, ${call.paramsType}{})`]
        : [`${head}${contextExpression}, ${call.paramsType}{`, ...fieldLines, `${indent}})`];
    }
    return [
      head,
      ...leading.map((argument) => `${indent}\t${argument},`),
      ...renderParamsArgumentLines(call, `${indent}\t`, this.parts.goSourceService),
      `${indent})`,
    ];
  }

  /**
   * Whether a method's params struct has an optional field, its own or a composed model's, which
   * names its endpoint test.
   *
   * @param method - a written method.
   * @param context - the SDK.
   * @returns whether it has one.
   */
  hasOptionalParams(method: IMethodModel, context: IGoSdkContext): boolean {
    const ownFields =
      context.namingContext.surface === GoSurface.v1
        ? listV1ParamsFields(method)
        : listParamsFields(method);
    return [
      ...ownFields,
      ...this.parts.goTypeService.goComposedBodyService
        .listEmbeddedModels(method, context)
        .flatMap(({ fields }) => fields),
    ].some(({ isRequired }) => !isRequired);
  }

  /** The rows of a struct literal's fields, each its key and its value. */
  private toFieldRows(fieldArguments: readonly IGoTestFieldArgument[]): string[][] {
    return fieldArguments.map(({ name, expression }) => [`${name}:`, `${expression},`]);
  }

  /** The path arguments, each a string; one the source cannot give is recorded as unfilled. */
  private buildPositionalArguments(
    method: IMethodModel,
    context: IGoSdkContext,
    source: IGoTestValueSource,
    omissions: IGoTestOmissions,
  ): string[] {
    return listPathArguments(method).flatMap((parameter) => {
      const argument = this.goTestValueService.renderScalar(parameter, context, source, true);
      if ('reason' in argument) {
        omissions.unfilledArguments.push(argument);
        return [];
      }
      return [argument.expression];
    });
  }

  /**
   * The struct's fields the test sets, in struct order, each with its value; the rest are recorded.
   * A v2 body held whole as one model (`findWholeBodyModelName`) is an object, so it is recorded too.
   */
  private listFields(
    method: IMethodModel,
    context: IGoSdkContext,
    values: IGoCallValues,
  ): IGoTestFieldArgument[] {
    const { surface } = context.namingContext;
    const wholeBodyModel = surface === GoSurface.v2 ? findWholeBodyModelName(method) : null;
    const wholeBody =
      wholeBodyModel !== null && values.source.writesEveryShape === true
        ? this.toWholeBodyArguments(method, wholeBodyModel, context, values)
        : null;
    if (wholeBodyModel !== null && wholeBody === null) {
      const isRequired = method.parameters.some(
        ({ location, isRequired: isBodyFieldRequired }) =>
          location === ParameterLocation.body && isBodyFieldRequired,
      );
      const omission = { wireName: wholeBodyModel, reason: toNotWrittenReason('an object') };
      (isRequired ? values.omissions.blocking : values.omissions.leftOut).push(omission);
    }
    const wholeListBody = findWholeBody(method);
    const fields = this.listStructFields(method, context, wholeBodyModel !== null).map((field) =>
      field === wholeListBody ? { ...field, isWholeBody: true } : field,
    );
    return [...this.toFieldArguments(fields, context, values), ...(wholeBody ?? [])];
  }

  /**
   * A sample's v2 body held whole as one model: the model's params form, with the value of each body
   * parameter the source sets. What it cannot write is recorded.
   */
  private toWholeBodyArguments(
    method: IMethodModel,
    modelName: string,
    context: IGoSdkContext,
    { omissions, owner, source }: IGoCallValues,
  ): IGoTestFieldArgument[] {
    const isSent = (parameter: IParameterModel): boolean =>
      parameter.location === ParameterLocation.body &&
      (parameter.isRequired || source.includesOptional) &&
      source.isSet(parameter);
    const entries = method.parameters.filter(isSent).flatMap((parameter) => {
      const value = source.resolveValue(parameter);
      return value === null ? [] : [{ wireName: parameter.wireName, value, isOptional: false }];
    });
    const argument = this.goSampleValueService.renderField(
      toWholeBodyField(modelName),
      { kind: TestValueKind.object, entries },
      owner,
      withRequestForms(context),
    );
    if ('reason' in argument) {
      omissions.blocking.push(argument);
      return [];
    }
    const name = this.parts.responseTypeService.toFieldName(modelName, context);
    return [{ ...argument, name }];
  }

  /** The fields the source sets, each with its value; a value it cannot write is recorded. */
  private toFieldArguments(
    fields: readonly IParameterModel[],
    context: IGoSdkContext,
    { omissions, owner, source }: IGoCallValues,
  ): IGoTestFieldArgument[] {
    const { surface } = context.namingContext;
    return fields.flatMap((parameter) => {
      if ((!parameter.isRequired && !source.includesOptional) || !source.isSet(parameter)) {
        return [];
      }
      const argument = this.renderFieldValue(parameter, context, source, owner);
      if ('reason' in argument) {
        (parameter.isRequired ? omissions.blocking : omissions.leftOut).push(argument);
        return [];
      }
      const name =
        surface === GoSurface.v1
          ? this.parts.v1TypeService.toFieldName(parameter.name, context)
          : this.parts.responseTypeService.toFieldName(parameter.name, context);
      return [{ ...argument, name }];
    });
  }

  /** A field's value: a scalar, or, in a sample, a value of any shape its type takes (R-M). */
  private renderFieldValue(
    parameter: IParameterModel,
    context: IGoSdkContext,
    source: IGoTestValueSource,
    owner: IGoSampleOwner,
  ): IGoTestArgument | IGoTestOmission {
    const scalar = this.goTestValueService.renderScalar(parameter, context, source, false);
    const value =
      'reason' in scalar && source.writesEveryShape === true
        ? source.resolveValue(parameter)
        : null;
    return value === null
      ? scalar
      : this.goSampleValueService.renderField(parameter, value, owner, context);
  }

  /**
   * The params struct's fields in its order (`orderParamsFieldsHeadersLast`: headers last, each run in
   * `orderSchemaFields` order); v2 sets no constants and no body fields when it holds the body whole.
   */
  private listStructFields(
    method: IMethodModel,
    context: IGoSdkContext,
    isBodyWhole: boolean,
  ): IParameterModel[] {
    const { sortsSchemaProperties: isSorted } = context.model;
    if (context.namingContext.surface === GoSurface.v1) {
      return orderParamsFieldsHeadersLast(listV1ParamsFields(method), isSorted);
    }
    return [
      ...listPathFields(method),
      ...orderParamsFieldsHeadersLast(listTestedParamsFields(method, isBodyWhole), isSorted),
    ];
  }
}
