import {
  type IMethodModel,
  type IParameterModel,
  type ISdkModel,
  orderSchemaFields,
  ParameterLocation,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { TestValueKind, UnwritableSdkModelException } from '@stainlex/writer-kit';

import { noResponseResult } from '../constants/go-method-result.constant.js';
import { findRawBody } from '../constants/go-raw-content.constant.js';
import { goTarget, resolveGoClientName } from '../constants/go-target.constant.js';
import {
  goTestScalarTypes,
  isOfGoTestType,
  toGoPathLiteral,
  writeGoTestLiteral,
} from '../constants/go-test-literal.constant.js';
import {
  findWholeBodyModelName,
  listParamsFields,
  listPathArguments,
  listPathFields,
  listV1ParamsFields,
} from '../constants/go-written-scope.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoTestArgument } from '../interfaces/i-go-test-argument.js';
import type { IGoTestCall } from '../interfaces/i-go-test-call.js';
import type { IGoTestCallParts } from '../interfaces/i-go-test-call-parts.js';
import type { IGoTestFieldArgument } from '../interfaces/i-go-test-field-argument.js';
import type { IGoTestOmission } from '../interfaces/i-go-test-omission.js';
import type { IGoTestOmissions } from '../interfaces/i-go-test-omissions.js';
import type { IGoTestValueSource } from '../interfaces/i-go-test-value-source.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';

/** How a reason names a shape the test writer does not write; any other is `an object`. */
const shapeNames: ReadonlyMap<TypeReferenceKind, string> = new Map([
  [TypeReferenceKind.enum, 'an enum'],
  [TypeReferenceKind.constant, 'a constant'],
  [TypeReferenceKind.array, 'a list'],
  [TypeReferenceKind.union, 'a union'],
]);

/** The file every v2 test uploads, and every raw body it sends (A:betafile_test.go:156@80df704, H:volume_test.go:115@8dd4897). */
const exampleFile: IGoTestArgument = {
  expression: 'io.Reader(bytes.NewBuffer([]byte("Example data")))',
  imports: ['bytes', 'io'],
};

/**
 * Says a value is of a shape the Go test writer does not write, worded to follow `is`.
 *
 * @param shape - the shape, for example `an enum`.
 * @returns the reason.
 */
const toNotWrittenReason = (shape: string): string =>
  `${shape}, which the Go test writer does not write yet`;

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
 *   skips the test; either is `Test/ValueOmitted`.
 * - **Fields** follow the struct's order: v2's path fields first, then each surface's rule
 *   (`orderSchemaFields`). A v2 constant field is left unset: the SDK sends it.
 * - **Layout.** A call with path arguments and a params struct puts each argument on its own line
 *   (H:instance_test.go:152-157@8dd4897, O:arrivalanddeparture_test.go:28-38@f279718); any other call
 *   is one line, the struct's fields aligned as gofmt aligns them.
 */
export class GoTestCallService {
  /**
   * @param parts - the naming, type and renderer services.
   */
  constructor(private readonly parts: IGoTestCallParts) {}

  /**
   * Writes a method's call from a value source.
   *
   * @param resource - the written resource that holds the method.
   * @param method - a written method that does not only stream.
   * @param context - the SDK.
   * @param source - where the values come from, and whether optional fields are filled.
   * @returns the call, with what it leaves out.
   */
  buildCall(
    resource: IGoWrittenResource,
    method: IMethodModel,
    context: IGoSdkContext,
    source: IGoTestValueSource,
  ): IGoTestCall {
    const { namingContext, packageName } = context;
    const omissions: IGoTestOmissions = { leftOut: [], blocking: [], unfilledArguments: [] };
    const positionalArguments = this.buildPositionalArguments(method, context, source, omissions);
    const rawBody = findRawBody(method);
    const fieldArguments = this.listFields(method, context, source, omissions);
    const servicePath = resource.resourcePath
      .map((name) => this.parts.goNamingService.toExportedName(name, namingContext))
      .join('.');
    return {
      callee: `client.${servicePath}.${this.parts.goNamingService.toMethodName(method.name, namingContext)}`,
      positionalArguments: [
        ...positionalArguments,
        ...(rawBody === null ? [] : [exampleFile.expression]),
      ],
      paramsType: this.hasParams(method, namingContext.surface)
        ? `${packageName}.${this.parts.goNamingService.toParamsTypeName(resource.resourcePath, method.name, namingContext)}`
        : null,
      fieldRows: fieldArguments.map(({ name, expression }) => [`${name}:`, `${expression},`]),
      imports: [
        ...new Set([
          ...(rawBody === null ? [] : exampleFile.imports),
          ...fieldArguments.flatMap(({ imports }) => imports),
        ]),
      ],
      hasResult: this.parts.goServiceRenderer.toMethodResult(method, context) !== noResponseResult,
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
    const rows = call.fieldRows;
    if (call.positionalArguments.length === 0) {
      if (rows.length === 0) {
        return [`${head}${contextExpression}, ${call.paramsType}{})`];
      }
      return [
        `${head}${contextExpression}, ${call.paramsType}{`,
        ...this.parts.goSourceService.alignColumns(rows, `${indent}\t`),
        `${indent}})`,
      ];
    }
    const struct =
      rows.length === 0
        ? [`${indent}\t${call.paramsType}{},`]
        : [
            `${indent}\t${call.paramsType}{`,
            ...this.parts.goSourceService.alignColumns(rows, `${indent}\t\t`),
            `${indent}\t},`,
          ];
    return [head, ...leading.map((argument) => `${indent}\t${argument},`), ...struct, `${indent})`];
  }

  /** The path arguments, each a string; one the source cannot give is recorded as unfilled. */
  private buildPositionalArguments(
    method: IMethodModel,
    context: IGoSdkContext,
    source: IGoTestValueSource,
    omissions: IGoTestOmissions,
  ): string[] {
    return listPathArguments(method).flatMap((parameter) => {
      const argument = this.renderScalar(parameter, context, source, true);
      if ('reason' in argument) {
        omissions.unfilledArguments.push(argument);
        return [];
      }
      return [argument.expression];
    });
  }

  /** Whether the method takes a params struct on the surface, as its declaration does. */
  private hasParams(method: IMethodModel, surface: GoSurface): boolean {
    return surface === GoSurface.v1
      ? listV1ParamsFields(method).length > 0
      : listParamsFields(method).length > 0;
  }

  /**
   * The struct's fields the test sets, in struct order, each with its value; the rest are recorded.
   * A v2 body held whole as one model (`findWholeBodyModelName`) is an object, so it is recorded too.
   */
  private listFields(
    method: IMethodModel,
    context: IGoSdkContext,
    source: IGoTestValueSource,
    omissions: IGoTestOmissions,
  ): IGoTestFieldArgument[] {
    const { surface } = context.namingContext;
    const wholeBodyModel = surface === GoSurface.v2 ? findWholeBodyModelName(method) : null;
    if (wholeBodyModel !== null) {
      const isRequired = method.parameters.some(
        ({ location, isRequired: isBodyFieldRequired }) =>
          location === ParameterLocation.body && isBodyFieldRequired,
      );
      const omission = { wireName: wholeBodyModel, reason: toNotWrittenReason('an object') };
      (isRequired ? omissions.blocking : omissions.leftOut).push(omission);
    }
    return this.listStructFields(method, context, wholeBodyModel !== null).flatMap((parameter) => {
      if ((!parameter.isRequired && !source.includesOptional) || !source.isSet(parameter)) {
        return [];
      }
      const argument = this.renderScalar(parameter, context, source, false);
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

  /**
   * The params struct's fields in its order (`orderSchemaFields`), without the v2 constants the SDK
   * sends itself, and without the body's fields when v2 holds the body whole.
   */
  private listStructFields(
    method: IMethodModel,
    context: IGoSdkContext,
    isBodyWhole: boolean,
  ): IParameterModel[] {
    if (context.namingContext.surface === GoSurface.v1) {
      return orderSchemaFields(listV1ParamsFields(method), context.model.sortsSchemaProperties);
    }
    const pathFields = listPathFields(method);
    const otherFields = listParamsFields(method).filter(
      (parameter) =>
        !pathFields.includes(parameter) &&
        parameter.type.kind !== TypeReferenceKind.constant &&
        !(isBodyWhole && parameter.location === ParameterLocation.body),
    );
    return [...pathFields, ...orderSchemaFields(otherFields, context.model.sortsSchemaProperties)];
  }

  /**
   * Writes one value: a scalar of the surface's form, or why it cannot be written.
   *
   * @param isPositional - whether it is a positional path argument rather than a struct field.
   */
  private renderScalar(
    parameter: IParameterModel,
    context: IGoSdkContext,
    source: IGoTestValueSource,
    isPositional: boolean,
  ): IGoTestArgument | IGoTestOmission {
    if (!isPositional && this.isWrittenFile(parameter.type, context.namingContext.surface)) {
      return exampleFile;
    }
    const goType = this.resolveGoType(parameter, context, isPositional);
    if (typeof goType !== 'string') {
      return goType;
    }
    const scalar = isPositional
      ? this.resolvePathLiteral(parameter, source, goType)
      : this.resolveScalar(parameter, source, goType);
    if (typeof scalar === 'object') {
      return scalar;
    }
    const isBare = parameter.isRequired && !parameter.type.isNullable;
    const expression = isPositional
      ? String(scalar)
      : writeGoTestLiteral(scalar, goType, context, isBare);
    return { expression, imports: [] };
  }

  /**
   * The source's value for a parameter, when it is a scalar of the Go type; else why it is not
   * written: the deriver's reason for a value with no valid derivation, or a value of another type.
   */
  private resolveScalar(
    parameter: IParameterModel,
    source: IGoTestValueSource,
    goType: string,
  ): string | number | boolean | IGoTestOmission {
    const value = source.resolveValue(parameter);
    if (value === null) {
      return this.toOmission(parameter, `a value the test has none of type ${goType} for`);
    }
    if (value.kind === TestValueKind.omitted) {
      return this.toOmission(parameter, value.reason);
    }
    const scalar = value.kind === TestValueKind.scalar ? value.value : null;
    if (!isOfGoTestType(scalar, goType)) {
      return this.toOmission(parameter, `a value the test has none of type ${goType} for`);
    }
    return scalar;
  }

  /**
   * The literal of a path argument (`toGoPathLiteral`): a `string` argument's text quoted, a number or
   * a boolean as the text the request's path carries (`K:client_test.go:41@4b86a0d` passes the
   * `default` example's `"dnedry"`; a README example may give a path param as a number, which no pin
   * shows, UNCONFIRMED); an `int64` or `float64` argument's number bare. Anything else has none.
   */
  private resolvePathLiteral(
    parameter: IParameterModel,
    source: IGoTestValueSource,
    goType: string,
  ): string | IGoTestOmission {
    const value = source.resolveValue(parameter);
    if (value?.kind === TestValueKind.omitted) {
      return this.toOmission(parameter, value.reason);
    }
    const scalar = value?.kind === TestValueKind.scalar ? value.value : null;
    const literal = scalar === null ? null : toGoPathLiteral(scalar, goType);
    return literal ?? this.toOmission(parameter, 'a value the test has no path text for');
  }

  /** Whether a v2 field is a file, which the test fills with its example reader. */
  private isWrittenFile(type: TypeReference, surface: GoSurface): boolean {
    return (
      surface === GoSurface.v2 &&
      type.kind === TypeReferenceKind.primitive &&
      type.primitive === PrimitiveKind.file
    );
  }

  /**
   * The Go scalar type a value is written as: a positional argument's
   * (`GoTypeService.toPathArgumentType`), whose bare literal is an untyped constant, else the
   * field's untagged primitive; or why the field's shape is not written.
   */
  private resolveGoType(
    parameter: IParameterModel,
    context: IGoSdkContext,
    isPositional: boolean,
  ): string | IGoTestOmission {
    const { type } = parameter;
    if (type.kind !== TypeReferenceKind.primitive) {
      return this.toOmission(
        parameter,
        toNotWrittenReason(this.describeShape(type, context.model)),
      );
    }
    const { surface } = context.namingContext;
    const goType = isPositional
      ? this.parts.goTypeService.toPathArgumentType(type, surface)
      : this.parts.goTypeService.toFormattedType(type, surface);
    if (goType === null || !goTestScalarTypes.has(goType)) {
      return this.toOmission(parameter, toNotWrittenReason(`a ${goType ?? type.primitive}`));
    }
    return goType;
  }

  /** An omission of a parameter's value. */
  private toOmission(parameter: IParameterModel, reason: string): IGoTestOmission {
    return { wireName: parameter.wireName, reason };
  }

  /** Names the shape of a non-primitive type, for the reason its value is not written. */
  private describeShape(type: TypeReference, model: ISdkModel): string {
    const isEnumModel =
      type.kind === TypeReferenceKind.model &&
      model.models.find(({ name }) => name === type.name)?.nonObjectType?.kind ===
        TypeReferenceKind.enum;
    return isEnumModel ? 'an enum' : (shapeNames.get(type.kind) ?? 'an object');
  }
}
