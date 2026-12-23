import {
  declaresSuccessResponse,
  type IMethodModel,
  type IObjectConstraintsModel,
  type IPropertyModel,
  type TypeReference,
} from '@stainlex/sdk-model';

import {
  describeUnservedResponse,
  isStreamRead,
} from '../constants/mock-unserved-operation.constant.js';
import { noFiniteValueReason } from '../constants/test-value-omission-reason.constant.js';
import { testValueOmittedCode } from '../constants/test-value-omitted-code.constant.js';
import { testValueShapeRows } from '../constants/test-value-shape-rows.constant.js';
import { toRowShape } from '../constants/unwritable-shape-row.constant.js';
import { TestValueKind } from '../enums/test-value-kind.enum.js';
import { UnwritableSdkModelException } from '../exceptions/unwritable-sdk-model.exception.js';
import type { IScalarComposition } from '../interfaces/i-scalar-composition.js';
import type { ITargetWarning } from '../interfaces/i-target-warning.js';
import type { ITestOmittedValue } from '../interfaces/i-test-omitted-value.js';
import type { ITestValueContext } from '../interfaces/i-test-value-context.js';
import type { TestValue } from '../interfaces/i-test-value.js';

/**
 * Records the values `TestValueDeriverService` cannot give as findings for the unwritable-shape
 * finder, which runs the same render the writer runs, and throws when a test is being written; and
 * describes a value with no valid derivation as the `Test/ValueOmitted` warning.
 *
 * @remarks
 * Stateless: every method reads only what it is given.
 */
export class TestValueFindingService {
  /**
   * @param target - the target whose tests take the values, which an exception names.
   */
  constructor(private readonly target: string) {}

  /**
   * Gives a composition no one value satisfies. A scalar composed with an object, array, union or
   * model part has no valid derivation (T11, D4; F35, task 124): it is a value that is left out of
   * the test with its nearest optional holder, or skips the test, with a `Test/ValueOmitted`
   * warning, as every other value with no valid derivation is. Any other refusal is still
   * recorded as an `unsatisfiableComposition` finding when the finder runs this render, and gives
   * `{}`, which no test uses. The caller has already resolved the composition
   * (`ITestValueTypeReader.resolveScalarComposition`), so its refusal is used as given rather than
   * resolved again. A test being written throws for a recorded one instead: the finder refuses the
   * shape first, so reaching it there is a bug. Both rules are stainlex's own, UNCONFIRMED against
   * Stainless.
   *
   * @param composition - the refused composition, as the resolution wrote it: why no value is proved,
   *   and whether that is a value with no valid derivation.
   * @param name - the property or parameter the value is for.
   * @param context - the render's findings, or none when a test is being written.
   * @returns a value with no valid derivation, or `{}`, an object with no entry.
   * @throws UnwritableSdkModelException when a recorded refusal has no finding being collected.
   */
  resolveScalarRefusal(
    composition: IScalarComposition,
    name: string,
    context: ITestValueContext,
  ): TestValue {
    const { refusal, hasNoDerivation } = composition;
    if (hasNoDerivation === true) {
      return this.toOmittedValue(
        name,
        `a composition no one value satisfies (${refusal})`,
        context,
      );
    }
    const reason = refusal ?? 'no value satisfies every part';
    const { findings } = context;
    if (findings === null) {
      throw new UnwritableSdkModelException(
        this.target,
        'a composition of scalars',
        `${reason}; the unwritable-shape finder refuses this before a test is written, so reaching it is a bug`,
      );
    }
    findings.shapes.push(
      toRowShape(testValueShapeRows.unsatisfiableComposition, {
        description: `${findings.subject}: ${reason}, so no test value satisfies every part`,
        specPointer: findings.specPointer,
        configKeyPath: null,
      }),
    );
    return { kind: TestValueKind.object, entries: [] };
  }

  /**
   * Keeps a property's value, or gives a property that has no finite value (a model that contains
   * itself, cut at its second appearance) a value with no valid derivation (rulings D4-a, D4-b): an
   * optional one is left out with a `Test/ValueOmitted` warning, never silently, and a required one
   * blocks its nearest optional holder or skips the test. A required nullable one is written as
   * `null`. A property whose render already recorded its own finding is left out (`null`).
   *
   * @param property - the property.
   * @param value - its value, or `null` when it has none.
   * @param shapeCount - how many findings were recorded before the value was rendered.
   * @param context - where the findings are collected, which names the subject; none on the writer
   *   pass.
   * @returns the value, `null` as a value, a value with no valid derivation, or `null` when the
   *   property is left out.
   */
  toPropertyValue(
    property: IPropertyModel,
    value: TestValue | null,
    shapeCount: number,
    context: ITestValueContext,
  ): TestValue | null {
    const isRecorded = (context.findings?.shapes.length ?? 0) > shapeCount;
    if (value !== null || isRecorded) {
      return value;
    }
    if (property.isRequired && property.type.isNullable) {
      return { kind: TestValueKind.scalar, value: null };
    }
    return this.toOmittedValue(property.wireName, noFiniteValueReason, context, property.type);
  }

  /**
   * Finds why no test of an operation can pass against a mock, whatever values it sends, as a value
   * with no valid derivation that skips its tests and is named `the operation`
   * (`describeOperationSkip`), or whose success body the mock cannot serve
   * (`describeUnservedResponse`); else the target's own reason, which its runtime's encoding gives.
   *
   * @param method - the method under test.
   * @param context - where the findings are collected, which names the subject; none on the writer
   *   pass.
   * @param targetReason - why the target's runtime cannot send this operation's request as the spec
   *   declares it, worded to follow `is`, checked after the reasons every target shares; `null` for
   *   none.
   * @returns the value, or `null` when the operation's tests can run.
   */
  findOperationSkip(
    method: IMethodModel,
    context: ITestValueContext,
    targetReason: string | null,
  ): ITestOmittedValue | null {
    const reason =
      this.describeOperationSkip(method) ?? describeUnservedResponse(method) ?? targetReason;
    return reason === null ? null : this.toOmittedValue('the operation', reason, context);
  }

  /**
   * Describes a value with no valid derivation (T11, D4; ruling D2-c), located where the findings
   * are collected, which is left out with its nearest optional holder or skips the test.
   *
   * @param name - the property or parameter the value is for.
   * @param reason - why no value is derived, worded to follow `is`.
   * @param context - where the findings are collected, which names the subject; none on the writer
   *   pass.
   * @param source - the object keywords or the type the value was derived from, by identity, when
   *   the omission names one (`ITestOmittedValue.source`); none by default.
   * @returns the value, never written.
   */
  toOmittedValue(
    name: string,
    reason: string,
    context: ITestValueContext,
    source?: IObjectConstraintsModel | TypeReference,
  ): ITestOmittedValue {
    return {
      kind: TestValueKind.omitted,
      name,
      reason,
      subject: context.findings?.subject ?? null,
      specPointer: context.findings?.specPointer ?? null,
      source,
    };
  }

  /**
   * Records a value no test can send as a `testValue` finding when the finder runs this render, and
   * leaves the value out (`null`). A test being written throws instead: the finder refuses the shape
   * first, so reaching it there is a bug.
   *
   * @param name - the property or parameter the value is for.
   * @param reason - what no value can satisfy, as `a string whose pattern …`.
   * @param context - the render's findings, or none when a test is being written.
   * @returns `null`.
   * @throws UnwritableSdkModelException when no finding is being collected.
   */
  recordValueRefusal(name: string, reason: string, context: ITestValueContext): null {
    const { findings } = context;
    if (findings === null) {
      throw new UnwritableSdkModelException(
        this.target,
        `a test value for ${name}`,
        `${reason}; the unwritable-shape finder refuses this before a test is written, so reaching it is a bug`,
      );
    }
    findings.shapes.push(
      toRowShape(testValueShapeRows.testValue, {
        description: `${findings.subject}: ${name} is ${reason}, so no test value satisfies the spec`,
        specPointer: findings.specPointer,
        configKeyPath: null,
        userDetail: name,
      }),
    );
    return null;
  }

  /**
   * Describes a value with no valid derivation, and what was done about it, as the stainlex-only
   * Warning `Test/ValueOmitted` (T11, D4).
   *
   * @param cause - the value.
   * @param consequence - what was done: the test is skipped, or an entry is left out of it.
   * @returns the warning, at the value's spec node.
   */
  toOmissionWarning(cause: ITestOmittedValue, consequence: string): ITargetWarning {
    const { name, reason, subject, specPointer } = cause;
    return {
      code: testValueOmittedCode,
      specPointer,
      description: `${subject ?? name}: ${consequence}, because ${name} is ${reason}`,
    };
  }

  /**
   * Says why no test of an operation can pass against a mock, worded to follow `is`.
   *
   * @remarks
   * An operation that declares responses, none of them a success (`declaresSuccessResponse`: a
   * `2xx`, `2XX` or `default`), is one no mock answers with success: only errors, or a `101`
   * WebSocket upgrade (T16). An operation whose only security alternative is `{}` (no
   * authentication) still sends the configured credentials at runtime, which the mock refuses; only
   * its tests are skipped (T17, F11, ruling I1). One that also accepts credentials keeps its tests.
   * An operation whose success response is read as a stream, an event stream or JSON Lines (F14), is
   * one the mock has no serializer for (Prism answers 500, "Cannot find serializer"), so its tests
   * are skipped too (M2b task 73), as is one whose success body Prism has no serializer for and no
   * string to send (`describeUnservedResponse`, task 138). `findOperationSkip` then takes the
   * target's own reason (TypeScript's: a multipart part its runtime renames, or a required form body
   * sent empty). Whether Stainless skips any of them is UNCONFIRMED.
   *
   * @returns the reason, or `null` when the operation's tests can run.
   */
  private describeOperationSkip(method: IMethodModel): string | null {
    const { responseStatuses, securityAlternatives } = method;
    if (responseStatuses.length > 0 && !declaresSuccessResponse(responseStatuses)) {
      return responseStatuses.includes('101')
        ? 'a WebSocket upgrade (101), which no mock answers'
        : 'declared with no success response, so no mock answers it';
    }
    if (isStreamRead(method)) {
      return `a stream (${method.responseMediaType ?? ''}), which the mock cannot serve`;
    }
    const isUnauthenticated =
      securityAlternatives.length > 0 &&
      securityAlternatives.every((alternative) => alternative.length === 0);
    return isUnauthenticated
      ? 'one with no authentication (its only security alternative is {}), while the test client sends credentials'
      : null;
  }
}
