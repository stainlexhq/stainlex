import {
  type IMethodModel,
  type IParameterModel,
  type ISdkModel,
  isParameterRequiredInSignature,
  ParameterLocation,
} from '@stainlex/sdk-model';
import {
  createTestValueModule,
  type ITestValueContext,
  type ITestValueModule,
  type ITestValueOutcome,
  type TestValue,
} from '@stainlex/writer-kit';

import { cliTarget } from '../constants/cli-target.constant.js';
import { CliFlagLocation } from '../enums/cli-flag-location.enum.js';
import type { ICliFlag } from '../interfaces/i-cli-flag.js';
import type { ICliFlagParameter } from '../interfaces/i-cli-flag-parameter.js';
import type { ICliTestValues } from '../interfaces/i-cli-test-values.js';
import { CliTestValueTypeReader } from './cli.test-value-type-reader.js';

/** Why a required parameter has no value when the deriver names no cause, worded to follow `is`. */
const noFiniteValueReason = 'of a type with no finite value';

/**
 * Derives the values a command's generated tests give its flags (F35, M10 task 809), with the deriver every
 * target's tests use.
 *
 * @remarks
 * A flag with no valid value is left out when the request does not require it, and stops the test with
 * its reason when it does: the Go SDK's own test of the method says the same (`Test/ValueOmitted`).
 */
export class CliTestValueService {
  /**
   * @param testValueModule - the shared deriver, wired for the CLI.
   */
  constructor(
    private readonly testValueModule: ITestValueModule = createTestValueModule(cliTarget),
  ) {}

  /**
   * Derives a command's values.
   *
   * @param method - the method it calls.
   * @param flags - its flags.
   * @param model - the SDK model.
   * @returns the values, in flag order.
   */
  deriveValues(method: IMethodModel, flags: readonly ICliFlag[], model: ISdkModel): ICliTestValues {
    const context = this.toContext(method, model);
    const selection = this.selectBodyFields(method, context);
    const values = new Map<ICliFlag, TestValue>();
    const blockingReasons = selection.blocking.map(({ name, reason }) => `${name} is ${reason}`);
    const sentPairs = this.pairParameters(method, flags).filter(
      ({ parameter }) =>
        !this.isBodyField(parameter, method) || selection.result.includes(parameter.wireName),
    );
    for (const { flag, parameter } of sentPairs) {
      const { blocking, result } = this.deriveValue(parameter, context);
      if (result !== null) {
        values.set(flag, result);
      } else if (isParameterRequiredInSignature(parameter)) {
        const [cause] = blocking;
        blockingReasons.push(`${parameter.wireName} is ${cause?.reason ?? noFiniteValueReason}`);
      }
    }
    return { values, blockingReason: blockingReasons[0] ?? null };
  }

  /** The wire names of the body fields the body's own keywords let a test send together. */
  private selectBodyFields(
    method: IMethodModel,
    context: ITestValueContext,
  ): ITestValueOutcome<string[]> {
    const outcome = this.testValueModule.testValueDeriverService.selectParamsFields(
      method.parameters.filter((parameter) => this.isBodyField(parameter, method)),
      method.paramsObjectConstraints,
      context,
    );
    return { ...outcome, result: outcome.result.map(({ wireName }) => wireName) };
  }

  /** Whether a parameter is one property of the body, not the body sent whole. */
  private isBodyField(
    { location, name }: IParameterModel,
    { bodyParameterName }: IMethodModel,
  ): boolean {
    return location === ParameterLocation.body && name !== bodyParameterName;
  }

  /**
   * Pairs each flag with the parameter it was mapped from, less a constant, which its flag sends itself, and
   * the field of a model the body composes, which is no parameter.
   */
  private pairParameters(method: IMethodModel, flags: readonly ICliFlag[]): ICliFlagParameter[] {
    return flags
      .filter(({ constantValue }) => constantValue === null)
      .flatMap((flag) => {
        const location =
          flag.location === CliFlagLocation.bodyRoot ? CliFlagLocation.body : flag.location;
        const parameter = method.parameters.find(
          (candidate) =>
            candidate.wireName === flag.wireName && String(candidate.location) === String(location),
        );
        return parameter === undefined ? [] : [{ flag, parameter }];
      });
  }

  /** One parameter's value; a query one's is also one the query string can carry. */
  private deriveValue(
    parameter: IParameterModel,
    context: ITestValueContext,
  ): ITestValueOutcome<TestValue | null> {
    const { testValueDeriverService } = this.testValueModule;
    const { example, location, name, type } = parameter;
    const located = { ...context, isCoerced: location !== ParameterLocation.body };
    return location === ParameterLocation.query
      ? testValueDeriverService.deriveQueryValue(type, name, located, example)
      : testValueDeriverService.derivePrunedValue(type, name, located, example);
  }

  /** What every value of a method is derived in, each field filled. */
  private toContext(method: IMethodModel, model: ISdkModel): ITestValueContext {
    return {
      includesOptional: true,
      model,
      typeReader: new CliTestValueTypeReader(model),
      isCoerced: false,
      modelsInProgress: [],
      findings: {
        shapes: [],
        subject: `method ${method.name}`,
        specPointer: method.specPointer,
      },
    };
  }
}
