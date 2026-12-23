import {
  type IMethodModel,
  type IParameterModel,
  ParameterLocation,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import type {
  ITestOmittedValue,
  ITestValueContext,
  ITestValueModule,
  ITestValueOutcome,
  TestValue,
} from '@stainlex/writer-kit';

import { pythonTarget } from '../constants/python-target.constant.js';
import { findScalarAnnotation } from '../constants/written-primitives.constant.js';
import type { IMethodTestContext } from '../interfaces/i-method-test-context.js';
import type { IPythonTestArgument } from '../interfaces/i-python-test-argument.js';
import type { IPythonTestCall } from '../interfaces/i-python-test-call.js';
import type { PythonLayoutService } from './python-layout.service.js';
import type { PythonTestValueService } from './python-test-value.service.js';

/**
 * Derives and writes the arguments of a generated test call (F35, M5a task 421; task 474):
 * - each value is derived by the writer-kit deriver (`TestValueDeriverService`), through the
 *   context's `PythonTestValueTypeReader`, and written as Python (`PythonTestValueService`); a
 *   query value through `deriveQueryValue` (T15 and the comma-join rule), any other through
 *   `derivePrunedValue`; every parameter but a body field is one the mock coerces (D3 I2);
 * - the body fields are the ones the body's object keywords allow (`selectParamsFields`, T4), a field
 *   they need marked required in either call, so one with no valid derivation blocks the call and
 *   is never left out below the keyword (fix rounds 1 and 2, L3);
 * - each type is read as Python's params side writes it (`IPythonTestValueTypeReader.toWrittenType`),
 *   so no key the params `TypedDict` leaves out is sent (fix round 1, L2), and a block that rewrite
 *   caused gets its Python reason (`rewordCause`, fix round 2, n4); a required parameter excluded
 *   from Python, which the signature drops, blocks the call (fix round 2, N2);
 * - an operation no test can pass against a mock (T16, T17, a stream, an unserved body) blocks the
 *   call before any value is derived (`findOperationSkip`); the Python runtime adds no reason of
 *   its own;
 * - a value with no valid derivation leaves out its nearest optional holder, an optional parameter
 *   included, and otherwise blocks the call (T11, D4). A value the deriver records a finding for (a
 *   schema no value satisfies) counts as one: Python leaves the parameter out or blocks the call,
 *   and keeps building, where TypeScript refuses the SDK (ON-67's posture: fewer tests, nothing
 *   wrong);
 * - the positional path value first, then the keyword arguments, the required ones first, as the
 *   resource signature orders them (`A tests/api_resources/beta/skills/test_versions.py:104-106@40155da`);
 * - a positional value is written bare only when the method has no other parameter
 *   (`O tests/api_resources/test_agency.py:22-24@b90fe1f`); otherwise as a keyword, even where it is
 *   the call's only argument; for several positional path parameters and nothing else no reference
 *   shows the form, so the same rule applies (UNCONFIRMED) (`O tests/api_resources/test_arrival_and_departure.py:26-30@b90fe1f`,
 *   `A tests/api_resources/test_models.py:23-25@40155da`).
 */
export class PythonTestArgumentsService {
  /**
   * @param testValueModule - the writer-kit deriver and its parts.
   * @param pythonTestValueService - writes each derived value as Python.
   * @param pythonLayoutService - names each parameter as its argument is written.
   */
  constructor(
    private readonly testValueModule: ITestValueModule,
    private readonly pythonTestValueService: PythonTestValueService,
    private readonly pythonLayoutService: PythonLayoutService,
  ) {}

  /**
   * Derives a call's arguments.
   *
   * @param method - a method Python writes.
   * @param context - the SDK model, the type reader and the resource.
   * @param isAllParams - whether the optional parameters are passed too.
   * @returns the arguments, whether the positional one is a keyword, what was left out of them and
   *   what blocks the call.
   */
  listArguments(
    method: IMethodModel,
    context: IMethodTestContext,
    isAllParams: boolean,
  ): IPythonTestCall {
    const parameters = this.pythonLayoutService.listWrittenParameters(method).map((parameter) => ({
      ...parameter,
      type: context.typeReader.toWrittenType(parameter.type),
    }));
    const valueContext = this.buildValueContext(method, context, isAllParams);
    const isPositionalKeyword = parameters.length > 1;
    const { testValueFindingService } = this.testValueModule.parts;
    const skip = testValueFindingService.findOperationSkip(method, valueContext, null);
    if (skip !== null) {
      return { arguments: [], isPositionalKeyword, leftOut: [], blocking: [skip] };
    }
    const selection = this.selectParameters(method, parameters, valueContext);
    const outcome: ITestValueOutcome<IPythonTestArgument[]> = {
      result: [],
      leftOut: [],
      blocking: [...this.listExcludedRequired(method, valueContext), ...selection.blocking],
    };
    for (const parameter of selection.result) {
      this.addArgument(parameter, valueContext, outcome);
    }
    const { typeReader } = context;
    return {
      arguments: outcome.result,
      isPositionalKeyword,
      leftOut: outcome.leftOut.map(({ wireName, cause }) => ({
        wireName,
        cause: typeReader.rewordCause(cause),
      })),
      blocking: outcome.blocking.map((cause) => typeReader.rewordCause(cause)),
    };
  }

  /**
   * Writes a call's arguments, each with its trailing comma.
   *
   * @param call - the arguments.
   * @param emptiedName - a path parameter written as `""`, for `test_path_params_<m>`; `null` for none.
   * @returns the argument texts.
   */
  renderArguments(call: IPythonTestCall, emptiedName: string | null): string[] {
    return call.arguments.map(({ name, value, isPositional }) => {
      const text = name === emptiedName ? '""' : value;
      return isPositional && !call.isPositionalKeyword ? `${text},` : `${name}=${text},`;
    });
  }

  /**
   * The path parameters `test_path_params_<m>` empties, one `pytest.raises` each: the keyword ones
   * first, then the positional ones in path order (`A tests/api_resources/beta/skills/test_versions.py:117-128@40155da`).
   * Only a string one is guarded against an empty value (task 1320), so only a string one is emptied.
   *
   * @param call - the call's arguments.
   * @returns the names, in that order.
   */
  listEmptiedPathNames(call: IPythonTestCall): string[] {
    const paths = call.arguments.filter(({ isGuardedPath }) => isGuardedPath);
    return [
      ...paths.filter(({ isPositional }) => !isPositional),
      ...paths.filter(({ isPositional }) => isPositional),
    ].map(({ name }) => name);
  }

  /** The context every value of the call is derived in, its findings named after the method. */
  private buildValueContext(
    method: IMethodModel,
    context: IMethodTestContext,
    isAllParams: boolean,
  ): ITestValueContext {
    return {
      includesOptional: isAllParams,
      model: context.model,
      typeReader: context.typeReader,
      isCoerced: false,
      modelsInProgress: [],
      findings: {
        shapes: [],
        subject: `method ${[...context.location.names, method.name].join('.')}`,
        specPointer: method.specPointer,
      },
    };
  }

  /**
   * The parameters the call passes, in signature order: the positional path values, then the
   * required keyword ones, then the optional ones in a call with all params; the body fields among
   * them as the body's keywords select them, a field they need marked required.
   */
  private selectParameters(
    method: IMethodModel,
    parameters: readonly IParameterModel[],
    context: ITestValueContext,
  ): ITestValueOutcome<IParameterModel[]> {
    const isBody = ({ location, isPositional }: IParameterModel): boolean =>
      !isPositional && location === ParameterLocation.body;
    const bodySelection = this.testValueModule.testValueDeriverService.selectParamsFields(
      parameters.filter(isBody),
      method.paramsObjectConstraints,
      context,
    );
    const keywords = parameters
      .filter((parameter) => !this.isPositionalPath(parameter))
      .flatMap((parameter) => {
        if (isBody(parameter)) {
          return bodySelection.result.filter(({ wireName }) => wireName === parameter.wireName);
        }
        return parameter.isRequired || context.includesOptional ? [parameter] : [];
      });
    return {
      result: [
        ...parameters.filter((parameter) => this.isPositionalPath(parameter)),
        ...keywords.filter(({ isRequired }) => isRequired),
        ...keywords.filter(({ isRequired }) => !isRequired),
      ],
      leftOut: [],
      blocking: bodySelection.blocking,
    };
  }

  /**
   * Derives one parameter's value and adds it to the call; when a value with no valid derivation
   * blocks it, an optional parameter is left out and a required one blocks the call.
   */
  private addArgument(
    parameter: IParameterModel,
    context: ITestValueContext,
    outcome: ITestValueOutcome<IPythonTestArgument[]>,
  ): void {
    const { result, leftOut, blocking } = this.deriveParameterValue(parameter, context);
    outcome.leftOut.push(...leftOut);
    const [cause] = blocking;
    if (cause === undefined && result !== null) {
      outcome.result.push({
        name: parameter.name,
        value: this.pythonTestValueService.writeValue(result),
        isGuardedPath:
          parameter.location === ParameterLocation.path &&
          findScalarAnnotation(parameter.type) === 'str',
        isPositional: this.isPositionalPath(parameter),
      });
    } else if (cause !== undefined && !parameter.isRequired) {
      outcome.leftOut.push({ wireName: parameter.wireName, cause });
    } else {
      outcome.blocking.push(...blocking);
    }
  }

  /**
   * Derives and prunes a parameter's value, its findings named after the parameter. A value the
   * deriver records a finding for, or one with no finite value, has no valid derivation here: the
   * deriver leaves such a value, or a required property inside it, out without marking it.
   */
  private deriveParameterValue(
    parameter: IParameterModel,
    context: ITestValueContext,
  ): ITestValueOutcome<TestValue | null> {
    const parameterContext = this.locateParameter(parameter, context);
    const shapes = parameterContext.findings?.shapes ?? [];
    const shapeCount = shapes.length;
    const outcome = this.deriveOutcome(parameter, parameterContext);
    const findingDescription = shapes[shapeCount]?.description ?? null;
    const hasValue = outcome.result !== null || outcome.blocking.length > 0;
    if (findingDescription === null && hasValue) {
      return outcome;
    }
    const cause = this.testValueModule.parts.testValueFindingService.toOmittedValue(
      parameter.wireName,
      this.describeNoValue(parameter.type, findingDescription),
      parameterContext,
    );
    return { result: null, leftOut: [], blocking: [cause] };
  }

  /** Derives and prunes a parameter's value: a query value through `deriveQueryValue` (T15). */
  private deriveOutcome(
    parameter: IParameterModel,
    context: ITestValueContext,
  ): ITestValueOutcome<TestValue | null> {
    const { testValueDeriverService } = this.testValueModule;
    const { type, name, example } = parameter;
    return parameter.location === ParameterLocation.query
      ? testValueDeriverService.deriveQueryValue(type, name, context, example)
      : testValueDeriverService.derivePrunedValue(type, name, context, example);
  }

  /**
   * Says why a parameter has no value, worded to follow `is`: the finding the deriver recorded, a
   * union every variant of which is excluded from Python, or a type with no finite value.
   */
  private describeNoValue(type: TypeReference, findingDescription: string | null): string {
    if (findingDescription !== null) {
      return `a value no test can send (${findingDescription})`;
    }
    const isEmptiedUnion = type.kind === TypeReferenceKind.union && type.variants.length === 0;
    return isEmptiedUnion
      ? 'a union every variant of which is excluded from Python'
      : 'a type with no finite value';
  }

  /**
   * The required parameters excluded from Python, each a value with no valid derivation: the
   * Python signature drops them (`ResourceMethodPartsService`, `ParamsFileService`), so no call can
   * send them, and a call without one breaks the operation's `required` (fix round 2, N2).
   */
  private listExcludedRequired(
    method: IMethodModel,
    context: ITestValueContext,
  ): ITestOmittedValue[] {
    return method.parameters
      .filter(
        ({ isRequired, excludedTargets }) => isRequired && excludedTargets.includes(pythonTarget),
      )
      .map((parameter) =>
        this.testValueModule.parts.testValueFindingService.toOmittedValue(
          parameter.wireName,
          'a required parameter excluded from Python, which the SDK method does not take',
          this.locateParameter(parameter, context),
        ),
      );
  }

  /**
   * The context a parameter's value is derived in: coerced unless it is a body field (D3 I2), its
   * findings named after the parameter and located at its spec node, sharing the call's shapes.
   */
  private locateParameter(
    parameter: IParameterModel,
    context: ITestValueContext,
  ): ITestValueContext {
    const { findings } = context;
    return {
      ...context,
      isCoerced: parameter.location !== ParameterLocation.body,
      findings:
        findings === null
          ? null
          : {
              ...findings,
              subject: `parameter ${parameter.wireName} of ${findings.subject}`,
              specPointer: parameter.specPointer,
            },
    };
  }

  /** Whether a parameter is a positional path value. */
  private isPositionalPath({ isPositional, location }: IParameterModel): boolean {
    return isPositional && location === ParameterLocation.path;
  }
}
