import { type IParameterModel, type IReadmeExampleModel, retryDefaults } from '@stainlex/sdk-model';
import {
  DiagnosticSeverity,
  type IOutputFile,
  type ITargetWarning,
  type TestValue,
  testValueOmittedCode,
} from '@stainlex/writer-kit';

import { renderClientTestDeclarations } from '../constants/go-client-test.constant.js';
import { goExampleResultName } from '../constants/go-readme-example.constant.js';
import { isStreamOnly, streamUnconfiguredEventStream } from '../constants/go-streaming.constant.js';
import {
  listMockTestImports,
  listSkipLines,
  renderMockClientLines,
  testNotWrittenCode,
} from '../constants/go-test-text.constant.js';
import {
  listWrittenMethods,
  listWrittenResources,
} from '../constants/go-written-scope.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoExampleTestParts } from '../interfaces/i-go-example-test-parts.js';
import type { IGoExampleTestSlot } from '../interfaces/i-go-example-test-slot.js';
import type { IGoExampleTestTarget } from '../interfaces/i-go-example-test-target.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoTestCall } from '../interfaces/i-go-test-call.js';
import type { IGoTestValueSource } from '../interfaces/i-go-test-value-source.js';

/** The README example slot `client_test.go` calls, and the file. */
const clientTestSlot: IGoExampleTestSlot = {
  slot: 'default',
  path: 'client_test.go',
  subject: 'its tests call',
};

/** The README example slot `usage_test.go` calls, and the file. */
const usageTestSlot: IGoExampleTestSlot = {
  slot: 'headline',
  path: 'usage_test.go',
  subject: 'its test calls',
};

/**
 * Writes the two tests that call a README example (F35, F23, M5b task 466; go-output-observed-v1,
 * "Tests"): `client_test.go`, written fresh, whose user-agent, retry and context tests call the
 * `readme.example_requests.default` example's method through a closure transport, and `usage_test.go`,
 * whose `TestUsage` calls the `headline` example against the mock.
 *
 * @remarks
 * - The slots are read from the pins: K's client tests call `Users.Get(…, "dnedry")`, its `default`
 *   example, and its usage test `Workflows.Trigger`, its `headline` one; O and H agree, each slot
 *   naming one method (test/fixtures/config/real/knocklabs-docs-7f0146cf/stainless.yml:436-454,
 *   OneBusAway-sdk-config:237-250, kernel-hypeman-ebac6953:232-241). Stainless requires both slots; a
 *   config without one, or whose example names a method these tests cannot call, gets no file and the
 *   Note `Test/NotWritten`.
 * - The usage test assigns the result to `assign_to`, else `response` (K, H), and logs
 *   `response_property`, else the whole result (O). O's `currentTime` and H's logged `Status`, which
 *   their configs do not set, follow no rule a pin states (UNCONFIRMED).
 * - On v1 a failed usage call is `t.Error` then `return` (O:usage_test.go:28-31@f279718, K); on v2
 *   `t.Fatalf` (H:usage_test.go:29-31@8dd4897, A), a vintage difference read as the surface's.
 * - An example value the test cannot write is the Warning `Test/ValueOmitted`, as an endpoint test's; a
 *   path argument with no text leaves the file out with `Test/NotWritten`, never an empty argument.
 */
export class GoExampleTestService {
  /**
   * @param parts - the call, layout, naming and field-name services.
   */
  constructor(private readonly parts: IGoExampleTestParts) {}

  /**
   * Writes `client_test.go` and `usage_test.go`, each when its example names a method they can call
   * with every path argument filled.
   *
   * @param context - the SDK.
   * @returns the files.
   */
  listFiles(context: IGoSdkContext): IOutputFile[] {
    const clientTarget = this.findCallableTarget(clientTestSlot.slot, context);
    const usageTarget = this.findCallableTarget(usageTestSlot.slot, context);
    return [
      ...(clientTarget === null ? [] : [this.buildClientTestFile(clientTarget, context)]),
      ...(usageTarget === null ? [] : [this.buildUsageTestFile(usageTarget, context)]),
    ];
  }

  /**
   * Lists the Note `Test/NotWritten` for each file not written and for the streaming client tests left
   * out, and the usage test's `Test/ValueOmitted` Warnings.
   *
   * @param context - the SDK.
   * @returns the findings.
   */
  listFindings(context: IGoSdkContext): ITargetWarning[] {
    return [
      ...[clientTestSlot, usageTestSlot].flatMap((slot) => this.listSlotNotes(slot, context)),
      ...this.listStreamingNotes(context),
      ...this.listUsageWarnings(context),
    ];
  }

  /**
   * The Note for a file not written: its slot is not set (at `readme.example_requests`), names a
   * method the tests cannot call (at the slot), or gives a path argument no text (at that param).
   */
  private listSlotNotes(
    { slot, path, subject }: IGoExampleTestSlot,
    context: IGoSdkContext,
  ): ITargetWarning[] {
    const slotKey = `readme.example_requests.${slot}`;
    const head = `${path} is not written: ${subject} the ${slotKey} example`;
    const target = this.findAwaitedTarget(slot, context);
    if (target === null) {
      const isSet = context.model.readmeExamples.some(({ name }) => name === slot);
      return [
        this.toNote(
          isSet
            ? `${head}, whose method the Go tests do not call`
            : `${head}, which the config does not set`,
          isSet ? slotKey : 'readme.example_requests',
        ),
      ];
    }
    const [unfilled] = this.buildCall(target, context).unfilledArguments;
    if (unfilled === undefined) {
      return [];
    }
    return [
      this.toNote(
        `${head}, whose ${unfilled.wireName} is ${unfilled.reason}`,
        `${slotKey}.params.${unfilled.wireName}`,
      ),
    ];
  }

  /**
   * The Note for H's and A's two streaming deadline tests, which `client_test.go` leaves out of a
   * streaming SDK (H:client_test.go:246-351@8dd4897): which streaming method they call is a rule no pin
   * states. It is located at the first streaming method.
   */
  private listStreamingNotes(context: IGoSdkContext): ITargetWarning[] {
    if (this.findCallableTarget(clientTestSlot.slot, context) === null) {
      return [];
    }
    const streamingMethod = listWrittenResources(context.model.resources)
      .flatMap(({ methods }) => listWrittenMethods(methods))
      .find(({ streaming }) => streaming !== null);
    if (streamingMethod === undefined) {
      return [];
    }
    return [
      {
        ...this.toNote(
          `${clientTestSlot.path} leaves out TestContextDeadlineStreaming and TestContextDeadlineStreamingWithRequestTimeout: which streaming method they call is a rule no pinned Go SDK states`,
          null,
        ),
        specPointer: streamingMethod.specPointer,
      },
    ];
  }

  /** The usage test's `Test/ValueOmitted` Warnings: each value left out, and a skip. */
  private listUsageWarnings(context: IGoSdkContext): ITargetWarning[] {
    const usageTarget = this.findCallableTarget(usageTestSlot.slot, context);
    // A skip the config asks for is no value left out.
    if (usageTarget?.method.goSkipTestReason !== null) {
      return [];
    }
    const call = this.buildCall(usageTarget, context);
    const subject = usageTestSlot.path;
    return [
      ...call.leftOut.map(({ wireName, reason }) => ({
        code: testValueOmittedCode,
        specPointer: usageTarget.method.specPointer,
        description: `${subject}: ${wireName} is left out of the test: ${reason}`,
      })),
      ...call.blocking.slice(0, 1).map(({ wireName, reason }) => ({
        code: testValueOmittedCode,
        specPointer: usageTarget.method.specPointer,
        description: `${subject}: the test is generated as skipped: ${wireName} is ${reason}`,
      })),
    ];
  }

  /** A `Test/NotWritten` Note located at a config key, or at `targets.go` with none. */
  private toNote(description: string, configKeyPath: string | null): ITargetWarning {
    return {
      code: testNotWrittenCode,
      severity: DiagnosticSeverity.note,
      specPointer: null,
      configKeyPath,
      description,
    };
  }

  /** The slot's target when its call fills every path argument, else `null`. */
  private findCallableTarget(slot: string, context: IGoSdkContext): IGoExampleTestTarget | null {
    const target = this.findAwaitedTarget(slot, context);
    if (target === null || this.buildCall(target, context).unfilledArguments.length > 0) {
      return null;
    }
    return target;
  }

  /** The slot's target, or `null` when it only streams: the tests read one call's error. */
  private findAwaitedTarget(slot: string, context: IGoSdkContext): IGoExampleTestTarget | null {
    const target = this.findTarget(slot, context);
    return target === null || isStreamOnly(target.method) ? null : target;
  }

  /**
   * Finds the README example in a slot and the written method it names.
   *
   * @param slot - the `readme.example_requests` slot.
   * @param context - the SDK.
   * @returns the example, its resource and its method, or `null` when the config sets no such slot
   *   or the method is the client's own. The method is as the SDK is written: an event stream no
   *   `streaming` block names always streams there.
   */
  findTarget(slot: string, context: IGoSdkContext): IGoExampleTestTarget | null {
    const example = context.model.readmeExamples.find(({ name }) => name === slot);
    if (example === undefined) {
      return null;
    }
    const resource = listWrittenResources(context.model.resources).find(
      ({ resourcePath }) => resourcePath.join('.') === example.resourcePath.join('.'),
    );
    const method = listWrittenMethods(resource?.methods ?? []).find(
      ({ name }) => name === example.methodName,
    );
    if (resource === undefined || method === undefined) {
      return null;
    }
    return { example, resource, method: streamUnconfiguredEventStream(method) };
  }

  /**
   * Reads the values a README example lists, by wire name.
   *
   * @param example - the README example.
   * @returns the value source of a call that sets the listed params and every optional one among them.
   */
  toExampleSource(example: IReadmeExampleModel): IGoTestValueSource {
    return {
      includesOptional: true,
      isSet: ({ wireName }: IParameterModel): boolean => Object.hasOwn(example.params, wireName),
      resolveValue: ({ wireName }: IParameterModel): TestValue | null => {
        const value = example.params[wireName];
        return value === undefined ? null : this.parts.snippetValueService.toTestValue(value);
      },
    };
  }

  /**
   * Writes what an example logs of its result: the whole result, or its `response_property`.
   *
   * @param resultName - the variable the result is assigned to.
   * @param responseProperty - the example's `response_property`, or `null`.
   * @param context - the SDK.
   * @returns for example `card` or `card.Token`.
   */
  toResultExpression(
    resultName: string,
    responseProperty: string | null,
    context: IGoSdkContext,
  ): string {
    if (responseProperty === null) {
      return resultName;
    }
    const fieldName =
      context.namingContext.surface === GoSurface.v1
        ? this.parts.v1TypeService.toFieldName(responseProperty, context)
        : this.parts.responseTypeService.toFieldName(responseProperty, context);
    return `${resultName}.${fieldName}`;
  }

  /** The example's call: each param it lists, as the method's arguments take it. */
  private buildCall(target: IGoExampleTestTarget, context: IGoSdkContext): IGoTestCall {
    return this.parts.goTestCallService.buildCall(
      target.resource,
      target.method,
      context,
      this.toExampleSource(target.example),
    );
  }

  /** `client_test.go`: the closure transport and the client tests, each calling the example. */
  private buildClientTestFile(target: IGoExampleTestTarget, context: IGoSdkContext): IOutputFile {
    const { goTestCallService } = this.parts;
    const call = this.buildCall(target, context);
    const maxRetries = target.method.requestDefaults?.maxRetries ?? retryDefaults.maxRetries;
    const declarations = renderClientTestDeclarations({
      clientConstructor: goTestCallService.toClientConstructor(context),
      clientName: context.model.client.className,
      optionArguments: goTestCallService.listOptionArguments(context),
      discardPrefix: call.hasResult ? '_, _ = ' : '_ = ',
      errorPrefix: call.hasResult ? '_, err := ' : 'err := ',
      attemptCount: maxRetries + 1,
      renderCall: (prefix, contextExpression, indent) =>
        goTestCallService.renderCallLines(call, prefix, contextExpression, indent),
    });
    const { modulePath } = context;
    return {
      path: clientTestSlot.path,
      content: `${context.header}${this.parts.goSourceRenderer.renderFile({
        packageName: `${context.packageName}_test`,
        imports: [
          ...new Set([
            ...['context', 'fmt', 'net/http', 'reflect', 'testing', 'time'],
            ...[modulePath, `${modulePath}/internal`, `${modulePath}/option`],
            ...call.imports,
          ]),
        ],
        declarations,
      })}`,
    };
  }

  /** `usage_test.go`: `TestUsage`, calling the example against the mock and logging its result. */
  private buildUsageTestFile(target: IGoExampleTestTarget, context: IGoSdkContext): IOutputFile {
    const { goTestCallService } = this.parts;
    const call = this.buildCall(target, context);
    const resultName = this.parts.goNamingService.toLocalName(
      target.example.assignTo ?? goExampleResultName,
      context.namingContext,
    );
    const lines = [
      'func TestUsage(t *testing.T) {',
      ...listSkipLines(target.method, context.model.testSettings, call.blocking),
      ...renderMockClientLines(
        goTestCallService.toClientConstructor(context),
        goTestCallService.listOptionArguments(context),
      ),
      ...goTestCallService.renderCallLines(
        call,
        call.hasResult ? `${resultName}, err := ` : 'err := ',
        'context.TODO()',
        '\t',
      ),
      ...this.renderUsageEnd(target, call.hasResult ? resultName : null, context),
      '}',
    ];
    return {
      path: usageTestSlot.path,
      content: `${context.header}${this.parts.goSourceRenderer.renderFile({
        packageName: `${context.packageName}_test`,
        imports: [...listMockTestImports(context.modulePath), ...call.imports],
        declarations: [lines.join('\n')],
      })}`,
    };
  }

  /** The usage test's end: the error checked as the surface's template does, then the result logged. */
  private renderUsageEnd(
    target: IGoExampleTestTarget,
    resultName: string | null,
    context: IGoSdkContext,
  ): string[] {
    const isV1 = context.namingContext.surface === GoSurface.v1;
    const errorLines = isV1
      ? ['\tif err != nil {', '\t\tt.Error(err)', '\t\treturn', '\t}']
      : ['\tif err != nil {', '\t\tt.Fatalf("err should be nil: %s", err.Error())', '\t}'];
    if (resultName === null) {
      return errorLines;
    }
    const logged = this.toResultExpression(resultName, target.example.responseProperty, context);
    return [...errorLines, `\tt.Logf("%+v\\n", ${logged})`];
  }
}
