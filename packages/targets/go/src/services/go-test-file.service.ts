import {
  type IMethodModel,
  type IParameterModel,
  ParameterLocation,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import {
  DiagnosticSeverity,
  type IOutputFile,
  type ITargetWarning,
  type ITestValueContext,
  type ITestValueFindings,
  type ITestValueOutcome,
  type IUnwritableShape,
  type TestValue,
  TestValueKind,
  testValueOmittedCode,
} from '@stainlex/writer-kit';

import { isStreamOnly } from '../constants/go-streaming.constant.js';
import {
  listMockTestImports,
  listSkipLines,
  renderEndpointErrorLines,
  renderMockClientLines,
  testNotWrittenCode,
} from '../constants/go-test-text.constant.js';
import {
  listWrittenMethods,
  listWrittenResources,
} from '../constants/go-written-scope.constant.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoTestCall } from '../interfaces/i-go-test-call.js';
import type { IGoTestFileParts } from '../interfaces/i-go-test-file-parts.js';
import type { IGoTestOmission } from '../interfaces/i-go-test-omission.js';
import type { IGoTestValueSource } from '../interfaces/i-go-test-value-source.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';
import { GoSampleTestValueTypeReader } from './go-sample.test-value-type-reader.js';

/** The suffix of a test whose method has optional params, which it fills (H:instance_test.go:17@8dd4897). */
const optionalParamsSuffix = 'WithOptionalParams';

/**
 * Writes the endpoint tests (F35, F23, M5b task 466; go-output-observed-v1, "Tests"): one bannered
 * `<resource>_test.go` per written resource, in package `<pkg>_test`, holding one
 * `Test<Resource><Method>[WithOptionalParams]` per method, in method order (O:stop_test.go@f279718,
 * H:instance_test.go@8dd4897).
 *
 * @remarks
 * - A method with optional params fills them all and is named `…WithOptionalParams`; one without
 *   fills its required params (H: `TestInstanceDelete`, `TestInstanceForkWithOptionalParams`).
 * - Each value is derived from the type by the writer-kit deriver (its spec example first, else the
 *   type's rules: a string is its parameter's wire name, a number `0`, a boolean `true`), so the
 *   request satisfies the mock (O: `F("input")`, `F(int64(0))`; K: `"message_id"`). O alone names a path
 *   argument by its Go name (`"stopID"`), a vintage difference; the wire name is A's and K's.
 * - A method that only streams has no test, as H's `LogsStreaming` has none (H:instance_test.go@8dd4897).
 * - `disable_mock_tests` writes every test as skipped (H:instance_test.go:18@8dd4897), and a method's own
 *   `skip_test_reason` its test, for that reason: such a method raises no finding of its values.
 * - What a test leaves out is the Warning `Test/ValueOmitted`, one per left-out value or skipped test.
 */
export class GoTestFileService {
  /**
   * @param parts - the naming, call, deriver and layout services.
   */
  constructor(private readonly parts: IGoTestFileParts) {}

  /**
   * Writes the endpoint test files.
   *
   * @param context - the SDK.
   * @param examplePaths - the test files written from the README's examples, whose names no endpoint
   *   test takes.
   * @returns one file per written resource with a tested method, in resource order.
   */
  listFiles(context: IGoSdkContext, examplePaths: readonly string[] = []): IOutputFile[] {
    return listWrittenResources(context.model.resources).flatMap((resource) => {
      const tests = this.listTestedMethods(resource)
        .map((method) => ({ method, call: this.buildCall(resource, method, context) }))
        .filter(({ call }) => call.unfilledArguments.length === 0);
      if (tests.length === 0) {
        return [];
      }
      const path = this.parts.goNamingService.goFileNameService.toTestFilePath(
        resource.resourcePath,
        context,
        examplePaths,
      );
      return [
        {
          path,
          content: `${context.header}${this.parts.goSourceRenderer.renderFile({
            packageName: `${context.packageName}_test`,
            imports: [
              'errors',
              ...listMockTestImports(context.modulePath),
              ...new Set(tests.flatMap(({ call }) => call.imports)),
            ],
            declarations: tests.map(({ method, call }) =>
              this.renderTest(resource, method, call, context),
            ),
          })}`,
        },
      ];
    });
  }

  /**
   * Lists what the endpoint tests leave out, as the Warning `Test/ValueOmitted` (F35, D4): each optional
   * value left out of a test, and each test generated as skipped; and, as the Note `Test/NotWritten`,
   * each test left out because a path argument has no value (an enum path parameter, which the writer
   * does not write yet), at its method's spec node.
   *
   * @param context - the SDK.
   * @returns the warnings, method by method.
   */
  listFindings(context: IGoSdkContext): ITargetWarning[] {
    return listWrittenResources(context.model.resources).flatMap((resource) =>
      this.listTestedMethods(resource).flatMap((method) => {
        const call = this.buildCall(resource, method, context);
        const subject = `method ${[...resource.resourcePath, method.name].join('.')}`;
        const [unfilled] = call.unfilledArguments;
        if (unfilled !== undefined) {
          return [
            {
              code: testNotWrittenCode,
              severity: DiagnosticSeverity.note,
              specPointer: method.specPointer,
              description: `${subject}: the test is not written: ${unfilled.wireName} is ${unfilled.reason}`,
            },
          ];
        }
        if (method.goSkipTestReason !== null) {
          return [];
        }
        return [
          ...call.leftOut.map(({ wireName, reason }) => ({
            code: testValueOmittedCode,
            specPointer: method.specPointer,
            description: `${subject}: ${wireName} is left out of the test with optional params: ${reason}`,
          })),
          ...call.blocking.slice(0, 1).map(({ wireName, reason }) => ({
            code: testValueOmittedCode,
            specPointer: method.specPointer,
            description: `${subject}: the test is generated as skipped: ${wireName} is ${reason}`,
          })),
        ];
      }),
    );
  }

  /**
   * Lists the test values no value satisfies: a scalar whose constraints contradict each other, such
   * as a `pattern` no string matches. The deriver records each as a shape, as it does for the other
   * targets, so the SDK is refused rather than written with a test it cannot fill (F35, T11).
   *
   * @param context - the SDK.
   * @returns the shapes, method by method, those whose test the config skips left out.
   */
  listUnwritableShapes(context: IGoSdkContext): IUnwritableShape[] {
    return listWrittenResources(context.model.resources).flatMap((resource) =>
      this.listTestedMethods(resource).flatMap((method) => {
        if (method.goSkipTestReason !== null) {
          return [];
        }
        const findings: ITestValueFindings = {
          shapes: [],
          subject: `method ${[...resource.resourcePath, method.name].join('.')}`,
          specPointer: method.specPointer,
        };
        this.buildCall(resource, method, context, findings);
        return findings.shapes;
      }),
    );
  }

  /** The methods of a resource that get a test: those written, but for one that only streams. */
  private listTestedMethods(resource: IGoWrittenResource): IMethodModel[] {
    return listWrittenMethods(resource.methods).filter((method) => !isStreamOnly(method));
  }

  /**
   * A method's call, its values derived from the types, its optional params filled when it has any. An
   * operation no mock answers with success (`findOperationSkip`) keeps its call, in a skipped test.
   * `findings` collects the values no value satisfies, for `listUnwritableShapes`.
   */
  private buildCall(
    resource: IGoWrittenResource,
    method: IMethodModel,
    context: IGoSdkContext,
    findings: ITestValueFindings | null = null,
  ): IGoTestCall {
    const { goTestCallService, testValueFindingService } = this.parts;
    const valueContext: ITestValueContext = {
      includesOptional: goTestCallService.hasOptionalParams(method, context),
      model: context.model,
      typeReader: new GoSampleTestValueTypeReader(context.model),
      isCoerced: false,
      modelsInProgress: [],
      findings,
    };
    const leftOut: IGoTestOmission[] = [];
    const source = this.toDerivedSource(valueContext, leftOut);
    const call = goTestCallService.buildCall(resource, method, context, source);
    const skip = testValueFindingService.findOperationSkip(method, valueContext, null);
    return skip === null
      ? { ...call, leftOut: [...call.leftOut, ...leftOut] }
      : { ...call, leftOut: [], blocking: [{ wireName: skip.name, reason: skip.reason }] };
  }

  /**
   * The values the writer-kit deriver gives each parameter from its type, and the value with no valid
   * derivation that leaves it out, when it has one.
   *
   * @param methodContext - what the method's values depend on besides their types.
   * @param leftOut - takes the optional fields left out of the objects, as their values are derived.
   */
  private toDerivedSource(
    methodContext: ITestValueContext,
    leftOut: IGoTestOmission[],
  ): IGoTestValueSource {
    return {
      includesOptional: methodContext.includesOptional,
      isSet: () => true,
      resolveValue: (parameter: IParameterModel): TestValue | null => {
        const shapes: IUnwritableShape[] = [];
        const outcome = this.deriveOutcome(parameter, {
          ...methodContext,
          isCoerced: parameter.location !== ParameterLocation.body,
          findings: {
            subject: parameter.wireName,
            specPointer: null,
            ...methodContext.findings,
            shapes,
          },
        });
        const [shape] = shapes;
        if (shape !== undefined) {
          return this.settleShape(parameter, shape, methodContext);
        }
        leftOut.push(
          ...outcome.leftOut.map(({ wireName, cause }) => ({ wireName, reason: cause.reason })),
        );
        return outcome.blocking[0] ?? outcome.result;
      },
    };
  }

  /** Derives a parameter's value, a query one as a query string can carry it (`deriveQueryValue`). */
  private deriveOutcome(
    { type, wireName, example, location }: IParameterModel,
    context: ITestValueContext,
  ): ITestValueOutcome<TestValue | null> {
    const { testValueDeriverService } = this.parts;
    return location === ParameterLocation.query
      ? testValueDeriverService.deriveQueryValue(type, wireName, context, example)
      : testValueDeriverService.derivePrunedValue(type, wireName, context, example);
  }

  /**
   * Settles a parameter some value of which nothing satisfies: a primitive's refuses the SDK, as the other
   * targets' does; one inside an object or a list leaves out that value, as it did before the Go tests wrote
   * any, so no SDK is refused for what only its tests send.
   */
  private settleShape(
    { type, wireName }: IParameterModel,
    shape: IUnwritableShape,
    { findings }: ITestValueContext,
  ): TestValue | null {
    if (type.kind === TypeReferenceKind.primitive) {
      findings?.shapes.push(shape);
      return null;
    }
    return {
      kind: TestValueKind.omitted,
      name: wireName,
      reason: `a value no test can send (${shape.description})`,
      subject: null,
      specPointer: null,
    };
  }

  /** One endpoint test. */
  private renderTest(
    resource: IGoWrittenResource,
    method: IMethodModel,
    call: IGoTestCall,
    context: IGoSdkContext,
  ): string {
    const { goNamingService, goTestCallService } = this.parts;
    const { namingContext, packageName } = context;
    const name = [
      'Test',
      goNamingService.toResourceTypePrefix(resource.resourcePath, namingContext),
      goNamingService.toMethodName(method.name, namingContext),
      goTestCallService.hasOptionalParams(method, context) ? optionalParamsSuffix : '',
    ].join('');
    return [
      `func ${name}(t *testing.T) {`,
      ...listSkipLines(method, context.model.testSettings, call.blocking),
      ...renderMockClientLines(
        goTestCallService.toClientConstructor(context),
        goTestCallService.listOptionArguments(context),
      ),
      ...goTestCallService.renderCallLines(
        call,
        call.hasResult ? '_, err := ' : 'err := ',
        'context.TODO()',
        '\t',
      ),
      ...renderEndpointErrorLines(packageName),
      '}',
    ].join('\n');
  }
}
