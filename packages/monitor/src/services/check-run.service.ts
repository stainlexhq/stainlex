import type { IMonotonicClock } from '@stainlex/conformance';
import { DiagnosticSeverity } from '@stainlex/diagnostics';

import {
  monitorAttemptHeader,
  monitorCheckHeader,
  monitorStepHeader,
  monitorUserAgentPrefix,
} from '../constants/monitor-request-identity.constant.js';
import {
  checkTimeLimitMs,
  defaultStepTimeoutMs,
  retryDelayMs,
} from '../constants/monitor-defaults.constant.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorFailureKind } from '../enums/monitor-failure-kind.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { ICheckAttempt } from '../interfaces/i-check-attempt.js';
import type { ICheckAttemptPlan } from '../interfaces/i-check-attempt-plan.js';
import type { ICheckExecution } from '../interfaces/i-check-execution.js';
import type { ICheckRunContext } from '../interfaces/i-check-run-context.js';
import type { ILoadedCheck } from '../interfaces/i-loaded-check.js';
import type { ILoadedStep } from '../interfaces/i-loaded-step.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorStepResult } from '../interfaces/i-monitor-step-result.js';
import type { IStepContext } from '../interfaces/i-step-context.js';
import type { IStepExecution } from '../interfaces/i-step-execution.js';
import type { IVariableScope } from '../interfaces/i-variable-scope.js';
import type { ITimer } from '../ports/timer.port.js';
import { ConditionEvaluatorService } from './condition-evaluator.service.js';
import { DurationParserService } from './duration-parser.service.js';
import { TemplateResolverService } from './template-resolver.service.js';
import { describeUnconvertedSteps } from './unconverted-step-text.function.js';
import type { StepExecutorService } from './step-executor.service.js';

/** The reason a step that starts after the check's limit fails with. */
const checkTimeoutReason = 'the check reached its 10-minute limit';

/**
 * Runs one check (F48, design §5 step 5): its attempts and retries, each attempt's steps in order, within the
 * check's 10-minute limit.
 */
export class CheckRunService {
  /**
   * @param executor - runs each step.
   * @param timer - waits between two attempts.
   * @param monotonicClock - measures the check against its limit.
   * @param monitorVersion - the stainlex CLI version, sent in the `user-agent` of every check request.
   */
  private readonly durations = new DurationParserService();

  private readonly templates = new TemplateResolverService();

  private readonly conditions = new ConditionEvaluatorService();

  constructor(
    private readonly executor: StepExecutorService,
    private readonly timer: ITimer,
    private readonly monotonicClock: IMonotonicClock,
    private readonly monitorVersion: string,
  ) {}

  /**
   * Runs one check.
   *
   * @remarks
   * A check whose pre-flight raised an Error is `skipped` with no attempt. Otherwise a failed attempt is retried
   * from step 1 with fresh variables, up to `retries` times, 1 000 ms apart on the timer; the check passes when any
   * attempt passes. The 10-minute limit is a deadline fixed when the check starts: no attempt starts within
   * 1 000 ms of it, each request's timeout and each pause are cut to the time left, and a step that would start
   * past it, a pause it cuts or a request that times out at it fails as `checkTimeout`. `recovered` and `missedRuns` stay `false` and
   * `0`: the run's transitions set them (appendix 2 §K.4).
   *
   * @param check - the loaded check.
   * @param context - the check's pre-flight, environment, SDK model and the run's Ajv and schema cache.
   * @param signal - aborts the step in flight and stops further attempts.
   * @returns the result, with the last attempt's steps, and the pre-flight's and last attempt's diagnostics.
   */
  async runCheck(
    check: ILoadedCheck,
    context: ICheckRunContext,
    signal: AbortSignal,
  ): Promise<ICheckExecution> {
    const startedMs = this.monotonicClock.nowMs();
    const maxAttempts = (check.file.retries ?? 0) + 1;
    const diagnostics = [...context.preflight.diagnostics, ...describeUnconvertedSteps(check)];
    if (diagnostics.some(({ severity }) => severity === DiagnosticSeverity.error)) {
      const steps = check.steps.map((step) => this.toStepResult(step, MonitorStepStatus.skipped));
      return {
        result: this.toCheckResult(check, {
          status: MonitorCheckStatus.skipped,
          attempts: 0,
          maxAttempts,
          durationMs: this.monotonicClock.nowMs() - startedMs,
          steps,
        }),
        diagnostics,
      };
    }
    const deadlineMs = startedMs + checkTimeLimitMs;
    let attempt = await this.runAttempt(check, context, { attempt: 1, deadlineMs }, signal);
    let attempts = 1;
    while (this.shouldRetry(attempt, attempts, maxAttempts, deadlineMs) && !signal.aborted) {
      await this.timer.wait(retryDelayMs, signal);
      attempts += 1;
      attempt = await this.runAttempt(check, context, { attempt: attempts, deadlineMs }, signal);
    }
    return {
      result: this.toCheckResult(check, {
        status: this.isPassing(attempt) ? MonitorCheckStatus.passed : MonitorCheckStatus.failed,
        attempts,
        maxAttempts,
        durationMs: this.monotonicClock.nowMs() - startedMs,
        steps: attempt.steps,
      }),
      diagnostics: [...diagnostics, ...attempt.diagnostics],
    };
  }

  /** Whether another attempt may start: the last one failed, attempts remain and the limit is not near. */
  private shouldRetry(
    attempt: ICheckAttempt,
    attempts: number,
    maxAttempts: number,
    deadlineMs: number,
  ): boolean {
    return (
      !this.isPassing(attempt) &&
      attempts < maxAttempts &&
      this.remainingMs(deadlineMs) > retryDelayMs
    );
  }

  /**
   * Runs every step of one attempt from fresh variables; the first failure leaves the rest `notRun`. A condition block
   * is decided anew in each attempt, and its steps are `skipped` when it did not hold.
   */
  private async runAttempt(
    check: ILoadedCheck,
    context: ICheckRunContext,
    plan: ICheckAttemptPlan,
    signal: AbortSignal,
  ): Promise<ICheckAttempt> {
    const stepContext = this.buildStepContext(check, context);
    const attempt: ICheckAttempt = { steps: [], diagnostics: [] };
    let extracted: Readonly<Record<string, string>> = {};
    for (const step of check.steps) {
      if (!this.isPassing(attempt)) {
        attempt.steps.push(this.toStepResult(step, MonitorStepStatus.notRun));
        continue;
      }
      const scope = { ...stepContext.scope, extracted };
      const execution = this.isSkipped(step, attempt)
        ? this.toSkippedExecution(step)
        : await this.runStep(
            step,
            {
              ...stepContext,
              defaultHeaders: this.buildIdentifyingHeaders(check, step, plan.attempt),
              scope,
            },
            plan.deadlineMs,
            signal,
          );
      const set = this.setUseVariables(step, execution, scope);
      extracted = { ...extracted, ...execution.extracted, ...set.extracted };
      attempt.steps.push(set.result);
      attempt.diagnostics.push(...execution.diagnostics);
    }
    return attempt;
  }

  /**
   * Runs one step within the check's deadline: a step past it, or a pause longer than the time left (after waiting
   * out that time), fails as `checkTimeout`; a request's timeout is cut to the time left, and a timeout at the
   * deadline is a `checkTimeout`.
   */
  private async runStep(
    step: ILoadedStep,
    stepContext: IStepContext,
    deadlineMs: number,
    signal: AbortSignal,
  ): Promise<IStepExecution> {
    const remainingMs = this.remainingMs(deadlineMs);
    const pauseMs =
      step.config.pause === undefined ? null : this.durations.parse(step.config.pause);
    if (remainingMs <= 0) {
      return this.toCheckTimeoutExecution(step);
    }
    if (pauseMs !== null && pauseMs > remainingMs) {
      await this.timer.wait(remainingMs, signal);
      return this.toCheckTimeoutExecution(step);
    }
    const execution = await this.executeStep(
      { ...step, timeoutMs: Math.min(step.timeoutMs, remainingMs) },
      stepContext,
      signal,
    );
    const isTimedOutAtDeadline =
      execution.result.failure?.kind === MonitorFailureKind.timeout &&
      this.remainingMs(deadlineMs) <= 0;
    return isTimedOutAtDeadline ? this.toCheckTimeoutExecution(step) : execution;
  }

  /**
   * Hands a step to the executor, or decides a condition block's own step here: it sends nothing (M17 design 2 §8.3).
   */
  private executeStep(
    step: ILoadedStep,
    stepContext: IStepContext,
    signal: AbortSignal,
  ): Promise<IStepExecution> {
    const condition = step.config.if;
    return condition === undefined
      ? this.executor.execute(step, stepContext, signal)
      : Promise.resolve(this.conditions.evaluate(step, condition, stepContext));
  }

  /**
   * After the last step a `use` expanded to passes, or is skipped because the used check ends in a condition block
   * that did not hold (M17; a use inside that block never ran, so its own `variables` are left unset), resolves that
   * `use` step's `variables` (innermost `use` first) against the variables so far, this step's extractions included;
   * a name with no value fails the step as `unresolvedVariable`.
   *
   * @param step - the step that ran.
   * @param execution - what it gave.
   * @param scope - the attempt's variables before this step.
   * @returns the step's result, and its extractions with the variables set added.
   */
  private setUseVariables(
    step: ILoadedStep,
    execution: IStepExecution,
    scope: IVariableScope,
  ): Pick<IStepExecution, 'result' | 'extracted'> {
    let extracted = { ...execution.extracted };
    for (const variables of this.listRanUseVariables(step, execution.result.status)) {
      for (const [name, template] of Object.entries(variables)) {
        const resolved = this.templates.resolve(template, {
          ...scope,
          extracted: { ...scope.extracted, ...extracted },
        });
        if (resolved.unresolvedNames.length > 0) {
          const reason = `no value for ${resolved.unresolvedNames.join(', ')} in the use step's variables`;
          const failure = { kind: MonitorFailureKind.unresolvedVariable, reason };
          return {
            result: { ...execution.result, status: MonitorStepStatus.failed, failure },
            extracted,
          };
        }
        extracted = { ...extracted, [name]: resolved.text };
      }
    }
    return { result: execution.result, extracted };
  }

  /**
   * Whether the step is `skipped`, never sent nor failed: an importer's `unconverted` marker (M17 design 2 §8.6), or a
   * step in a condition block whose `if` did not hold in this attempt (§8.3), where the block's own step ran just
   * before, so its result holds the outcome.
   */
  private isSkipped(step: ILoadedStep, attempt: ICheckAttempt): boolean {
    const blockIndex = step.guard?.blockIndex;
    const isGuardUnmet =
      blockIndex !== undefined &&
      attempt.steps.find(({ index }) => index === blockIndex)?.condition?.isMet === false;
    return isGuardUnmet || step.config.unconverted !== undefined;
  }

  /**
   * The `variables` of the uses that ran, innermost first: every one after a passed step; after a step skipped by a
   * condition block, only those of the uses around that block, since a use inside it never ran (M17); none after a
   * failure.
   */
  private listRanUseVariables(
    step: ILoadedStep,
    status: MonitorStepStatus,
  ): ReadonlyArray<Readonly<Record<string, string>>> {
    const useVariables = step.useVariables ?? [];
    if (status === MonitorStepStatus.skipped) {
      return useVariables.slice(step.useVariablesInBlock ?? 0);
    }
    return status === MonitorStepStatus.passed ? useVariables : [];
  }

  /** Whether no step of the attempt so far has failed. */
  private isPassing(attempt: ICheckAttempt): boolean {
    return attempt.steps.every(({ status }) => status !== MonitorStepStatus.failed);
  }

  /** The milliseconds left before the check's deadline. */
  private remainingMs(deadlineMs: number): number {
    return deadlineMs - this.monotonicClock.nowMs();
  }

  /** The headers that tell the customer a request is the monitor's: user agent, check, step and attempt. */
  private buildIdentifyingHeaders(
    check: ILoadedCheck,
    step: ILoadedStep,
    attempt: number,
  ): Record<string, string> {
    return {
      'user-agent': `${monitorUserAgentPrefix}/${this.monitorVersion}`,
      [monitorCheckHeader]: check.file.name,
      [monitorStepHeader]: String(step.index),
      [monitorAttemptHeader]: String(attempt),
    };
  }

  /**
   * What every step of one attempt starts from: built-ins, then the environment's variables, then the check's
   * (design §5 step 5), with no extracted value yet.
   */
  private buildStepContext(check: ILoadedCheck, context: ICheckRunContext): IStepContext {
    const { baseUrl, redactionSet, allowedHosts } = context.preflight;
    return {
      scope: {
        builtIns: baseUrl === null ? {} : { baseUrl },
        environmentVariables: context.environmentConfig?.variables ?? {},
        checkVariables: check.file.variables ?? {},
        extracted: {},
        environment: context.environment,
      },
      baseUrl,
      environmentHeaders: context.environmentConfig?.headers ?? {},
      defaultHeaders: {},
      defaultTimeoutMs: check.file.timeoutMs ?? defaultStepTimeoutMs,
      redactionSet,
      allowedHosts,
      apiModel: context.apiModel,
      validatorSource: context.validatorSource,
      schemaCache: context.schemaCache,
    };
  }

  /** A step of a condition block that did not hold, or a marker: `skipped`, never sent (M17 design 2 §8.3, §8.6). */
  private toSkippedExecution(step: ILoadedStep): IStepExecution {
    return {
      result: this.toStepResult(step, MonitorStepStatus.skipped),
      extracted: {},
      diagnostics: [],
      exchange: null,
    };
  }

  /** A step the check's deadline ended. */
  private toCheckTimeoutExecution(step: ILoadedStep): IStepExecution {
    return {
      result: {
        ...this.toStepResult(step, MonitorStepStatus.failed),
        failure: { kind: MonitorFailureKind.checkTimeout, reason: checkTimeoutReason },
      },
      extracted: {},
      diagnostics: [],
      exchange: null,
    };
  }

  /** A step result with no evidence: one never run, or skipped with its check. */
  private toStepResult(step: ILoadedStep, status: MonitorStepStatus): IMonitorStepResult {
    return {
      index: step.index,
      label: step.label,
      status,
      failure: null,
      request: null,
      response: null,
      assertions: [],
      extracted: [],
      logLines: [],
      scriptsRun: 0,
      scriptsPassed: 0,
    };
  }

  /** The check's result; the transition fields keep their defaults. */
  private toCheckResult(
    check: ILoadedCheck,
    fields: Pick<
      IMonitorCheckResult,
      'status' | 'attempts' | 'maxAttempts' | 'durationMs' | 'steps'
    >,
  ): IMonitorCheckResult {
    return {
      name: check.file.name,
      file: check.path,
      ...fields,
      recovered: false,
      missedRuns: 0,
      overlapSkipped: 0,
    };
  }
}
