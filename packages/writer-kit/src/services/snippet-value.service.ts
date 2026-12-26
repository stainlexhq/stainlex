import type { JsonValue } from '@stainlex/config';
import {
  type IMethodModel,
  type IParameterModel,
  type IReadmeExampleModel,
  isParameterRequiredInSignature,
  isParamsField,
  isPositionalArgument,
  isSpreadBody,
  type ISdkModel,
  ParameterLocation,
} from '@stainlex/sdk-model';

import { TestValueKind } from '../enums/test-value-kind.enum.js';
import type { ILocatedResourceMethod } from '../interfaces/i-located-resource-method.js';
import type { SnippetField } from '../interfaces/i-snippet-value-source.js';
import type { ITestOmittedValue } from '../interfaces/i-test-omitted-value.js';
import type { TestValue } from '../interfaces/i-test-value.js';
import type { ITestValueContext } from '../interfaces/i-test-value-context.js';
import type { ITestValueEntry } from '../interfaces/i-test-value-entry.js';
import type { ITestValueOutcome } from '../interfaces/i-test-value-outcome.js';
import type { ITestValueTypeReader } from '../ports/test-value-type-reader.port.js';
import type { TestValueDeriverService } from './test-value-deriver.service.js';
import type { TestValueFindingService } from './test-value-finding.service.js';

/** Why a file value stops a language snippet, worded to follow `is`. */
const fileValueReason = 'a file, which a generated snippet has no form for';

/** Why a required value a README example leaves out stops a snippet, worded to follow `is`. */
const exampleGapReason = 'a required value the README example does not give';

/**
 * Finds the values a snippet sends, for the language snippets and the curl snippet alike (F36,
 * D173): the method's README example, else each required parameter's value derived from its type.
 *
 * @remarks
 * A derived value is the generated tests' (`TestValueDeriverService`, required fields only), so a
 * snippet sends what a test would. A value the deriver records a shape for, or a type with no finite
 * value, has no valid derivation, and blocks the parameter as `Test/ValueOmitted` words it.
 */
export class SnippetValueService {
  /**
   * @param testValueDeriverService - derives a value from a type.
   * @param testValueFindingService - words a value with no valid derivation.
   */
  constructor(
    private readonly testValueDeriverService: TestValueDeriverService,
    private readonly testValueFindingService: TestValueFindingService,
  ) {}

  /**
   * Finds the README example that calls a method: the first slot that names it.
   *
   * @param model - the SDK model.
   * @param located - the method and the resources that reach it.
   * @returns the example, or `undefined` when no slot names the method.
   */
  findReadmeExample(
    model: ISdkModel,
    located: ILocatedResourceMethod,
  ): IReadmeExampleModel | undefined {
    return model.readmeExamples.find(
      ({ methodName, resourcePath }) =>
        methodName === located.method.name &&
        resourcePath.join('.') === located.resourcePath.join('.'),
    );
  }

  /**
   * Builds the context every derived value of a method is found in, its findings named after the
   * method so the deriver records a shape instead of throwing.
   *
   * @param model - the SDK model.
   * @param located - the method and the resources that reach it.
   * @param typeReader - the reader of the types at a request's position.
   */
  buildValueContext(
    model: ISdkModel,
    located: ILocatedResourceMethod,
    typeReader: ITestValueTypeReader,
  ): ITestValueContext {
    const { method } = located;
    return {
      includesOptional: false,
      model,
      typeReader,
      isCoerced: false,
      modelsInProgress: [],
      findings: {
        shapes: [],
        subject: `method ${[...located.resourcePath, method.name].join('.')}`,
        specPointer: method.specPointer,
      },
    };
  }

  /**
   * Lists the parameters a call must give, in parameter order: the ones the signature requires, and
   * every positional one, optional or not (Petstore v3's array body `users`), because a call cannot
   * skip an argument in the middle and a snippet without its body shows nothing.
   *
   * @param method - the method.
   * @param target - a target whose excluded parameters are left out, or `null` for none (curl).
   */
  listRequiredParameters(method: IMethodModel, target: string | null): IParameterModel[] {
    return method.parameters.filter(
      (parameter) =>
        (isPositionalArgument(parameter) ||
          (isParamsField(parameter) && isParameterRequiredInSignature(parameter))) &&
        (target === null || !parameter.excludedTargets.includes(target)),
    );
  }

  /**
   * Lists the required parameters a README example leaves out: its `file_param`, which the README
   * section supplies itself, or any other the example does not set. A spread body is set through its
   * variants' fields, so it is never one. An optional positional argument never is either: the SDK
   * model drops an example that leaves one out (`ReadmeExample/MissingParam`), so the snippet
   * derives its values instead.
   *
   * @param located - the method and the resources that reach it.
   * @param example - the method's README example.
   * @param target - a target whose excluded parameters are left out, or `null` for none (curl).
   */
  listExampleGaps(
    located: ILocatedResourceMethod,
    example: IReadmeExampleModel,
    target: string | null,
  ): IParameterModel[] {
    const { method } = located;
    return this.listRequiredParameters(method, target).filter(
      (parameter) =>
        !isSpreadBody(method, parameter) && !Object.hasOwn(example.params, parameter.wireName),
    );
  }

  /**
   * Words a required value no snippet can send: a file, or one a README example leaves out.
   *
   * @param wireName - the parameter's wire name.
   * @param isFile - whether the value is a file.
   * @param context - the method's context, which names the subject.
   */
  toUnsentValue(wireName: string, isFile: boolean, context: ITestValueContext): ITestOmittedValue {
    const reason = isFile ? fileValueReason : exampleGapReason;
    return this.testValueFindingService.toOmittedValue(wireName, reason, context);
  }

  /**
   * Derives the required fields of the declared models a body composes
   * (`IMethodModel.paramsComposedModels`), which the params object holds beside its own fields and
   * no parameter lists.
   *
   * @param method - the method.
   * @param context - the method's context (`buildValueContext`).
   * @returns one entry per field, in composition order, without those a body parameter already sets.
   */
  deriveComposedEntries(method: IMethodModel, context: ITestValueContext): ITestValueEntry[] {
    const ownNames = method.parameters
      .filter(({ location }) => location === ParameterLocation.body)
      .map(({ wireName }) => wireName);
    return this.testValueDeriverService
      .collectComposedEntries(method.paramsComposedModels, context)
      .filter(({ wireName }) => !ownNames.includes(wireName));
  }

  /**
   * Derives a parameter's value as entries: its own, or a spread body's fields, as its params type
   * takes them.
   *
   * @param parameter - the parameter.
   * @param methodContext - the method's context (`buildValueContext`).
   * @param isSpread - whether the parameter is a body spread into its variants' fields.
   * @returns the entries, or the cause that blocks the parameter.
   */
  deriveEntries(
    parameter: SnippetField,
    methodContext: ITestValueContext,
    isSpread: boolean,
  ): ITestValueEntry[] | ITestOmittedValue {
    const { wireName } = parameter;
    const context = { ...methodContext, isCoerced: parameter.location !== ParameterLocation.body };
    const shapeCount = methodContext.findings?.shapes.length ?? 0;
    const value = this.settleValue(
      wireName,
      this.deriveOutcome(parameter, context),
      context,
      shapeCount,
    );
    if (value.kind === TestValueKind.omitted) {
      return value;
    }
    const isSpreadObject = isSpread && value.kind === TestValueKind.object;
    return isSpreadObject ? [...value.entries] : [{ wireName, value, isOptional: false }];
  }

  /**
   * Settles a derivation: its value, or the value with no valid derivation that blocks it, or a
   * shape the deriver recorded, or a type with no finite value, worded as `Test/ValueOmitted` words
   * them.
   *
   * @param wireName - the parameter's wire name.
   * @param outcome - the pruned derivation.
   * @param context - the parameter's context, whose findings hold any shape recorded.
   * @param shapeCount - how many shapes were recorded before the derivation.
   */
  private settleValue(
    wireName: string,
    outcome: ITestValueOutcome<TestValue | null>,
    context: ITestValueContext,
    shapeCount: number,
  ): TestValue {
    const [blocking] = outcome.blocking;
    if (blocking !== undefined) {
      return blocking;
    }
    const shape = context.findings?.shapes.at(shapeCount);
    if (outcome.result !== null && shape === undefined) {
      return outcome.result;
    }
    const reason =
      shape === undefined
        ? 'a type with no finite value'
        : `a value no snippet can send (${shape.description})`;
    return this.testValueFindingService.toOmittedValue(wireName, reason, context);
  }

  /** Derives and prunes a parameter's value: a query value through `deriveQueryValue` (T15). */
  private deriveOutcome(
    parameter: SnippetField,
    context: ITestValueContext,
  ): ITestValueOutcome<TestValue | null> {
    const { type, name, example } = parameter;
    return parameter.location === ParameterLocation.query
      ? this.testValueDeriverService.deriveQueryValue(type, name, context, example)
      : this.testValueDeriverService.derivePrunedValue(type, name, context, example);
  }

  /**
   * Reads a README example's JSON value as a test value.
   *
   * @param value - the value.
   * @returns the same value, structured.
   */
  toTestValue(value: JsonValue): TestValue {
    if (Array.isArray(value)) {
      return {
        kind: TestValueKind.list,
        items: value.map((item: JsonValue) => this.toTestValue(item)),
      };
    }
    if (value !== null && typeof value === 'object') {
      return {
        kind: TestValueKind.object,
        entries: Object.entries(value).map(([wireName, item]) => ({
          wireName,
          value: this.toTestValue(item),
          isOptional: false,
        })),
      };
    }
    return { kind: TestValueKind.scalar, value };
  }
}
