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
import type { IStepContext } from '../interfaces/i-step-context.js';
import type { IStepExecution } from '../interfaces/i-step-execution.js';
import type { IVariableScope } from '../interfaces/i-variable-scope.js';
import type { ITimer } from '../ports/timer.port.js';
import { toCheckFileFacts } from './check-file-facts.function.js';
import { ConditionEvaluatorService } from './condition-evaluator.service.js';
import { DurationParserService } from './duration-parser.service.js';
import {
  toCheckTimeoutExecution,
  toSkippedExecution,
  toStepResult,
} from './step-execution-result.function.js';
import { TemplateResolverService } from './template-resolver.service.js';
import { describeUnconvertedSteps } from './unconverted-step-text.function.js';
import type { StepExecutorService } from './step-executor.service.js';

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
   * A check whose pre-flight raised an Error, or whose every step is an importer marker (it would run nothing, M17
   * ruling R32), is `skipped` with no attempt. Otherwise a failed attempt is retried
   * from step 1 with fresh variables, up to `retries` times, 1 000 ms apart on the timer; the check passes when any
   * attempt passes. The 10-minute limit is a deadline fixed when the check starts: no attempt starts within
   * 1 000 ms of it, each request's timeout and each pause are cut to the time left, and a step that would start
   * past it, a pause it cuts or a request that times out at it fails as `checkTimeout`.
   *
   * The run's own deadline (F50, appendix 2 §G) ends the attempt under way and starts no other. An attempt cut short
   * says nothing about the service and is dropped: the check is `failed` when a whole attempt before it failed, else
   * `notRun`. So a check that always outlasts the run still alerts once one attempt has failed.
   *
   * `recovered` and `missedRuns` stay `false` and `0`: the run's transitions set them (appendix 2 §K.4).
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
    const diagnostics = [...context.preflight.diagnostics, ...describeUnconvertedSteps(check)];
    if (
      diagnostics.some(({ severity }) => severity === DiagnosticSeverity.error) ||
      check.steps.every(({ config }) => config.unconverted !== undefined)
    ) {
      const { skipped } = MonitorCheckStatus;
      const result = this.toUnrunResult(check, skipped, MonitorStepStatus.skipped, startedMs);
      return { result, diagnostics };
    }
    const attempts = await this.runAttempts(check, context, startedMs + checkTimeLimitMs, signal);
    const last = attempts.at(-1);
    if (last === undefined) {
      const { notRun } = MonitorCheckStatus;
      const result = this.toUnrunResult(check, notRun, MonitorStepStatus.notRun, startedMs);
      return { result, diagnostics };
    }
    return {
      result: this.toCheckResult(check, {
        status: this.isPassing(last) ? MonitorCheckStatus.passed : MonitorCheckStatus.failed,
        attempts: attempts.length,
        durationMs: this.monotonicClock.nowMs() - startedMs,
        steps: last.steps,
      }),
      diagnostics: [...diagnostics, ...last.diagnostics],
    };
  }

  /**
   * Runs the attempts until one passes, none is left or the time is up.
   *
   * @returns the whole attempts in order; none when the run's deadline came before the end of the first.
   */
  private async runAttempts(
    check: ILoadedCheck,
    context: ICheckRunContext,
    deadlineMs: number,
    signal: AbortSignal,
  ): Promise<ICheckAttempt[]> {
    const attempts: ICheckAttempt[] = [];
    let attempt = await this.runAttemptInTime(check, context, { attempt: 1, deadlineMs }, signal);
    while (attempt !== null) {
      attempts.push(attempt);
      const isLast = attempts.length > (check.file.retries ?? 0);
      if (isLast || signal.aborted || !this.shouldRetry(attempt, deadlineMs)) {
        break;
      }
      await this.timer.wait(retryDelayMs, signal);
      const plan = { attempt: attempts.length + 1, deadlineMs };
      attempt = await this.runAttemptInTime(check, context, plan, signal);
    }
    return attempts;
  }

  /** One attempt, or `null` when the run's deadline came before its end. */
  private runAttemptInTime(
    check: ILoadedCheck,
    context: ICheckRunContext,
    plan: ICheckAttemptPlan,
    signal: AbortSignal,
  ): Promise<ICheckAttempt | null> {
    const run = (bounded: AbortSignal): Promise<ICheckAttempt> =>
      this.runAttempt(check, context, plan, bounded);
    return context.deadline?.settleCheckWork(run, signal) ?? run(signal);
  }

  /** Whether the attempt calls for another: it failed and the check's limit is not near. */
  private shouldRetry(attempt: ICheckAttempt, deadlineMs: number): boolean {
    return !this.isPassing(attempt) && this.remainingMs(deadlineMs) > retryDelayMs;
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
        attempt.steps.push(toStepResult(step, MonitorStepStatus.notRun));
        continue;
      }
      const scope = { ...stepContext.scope, extracted };
      const isGuardUnmet = this.isGuardUnmet(step, attempt);
      const execution =
        isGuardUnmet || step.config.unconverted !== undefined
          ? toSkippedExecution(step, !isGuardUnmet)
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
      return toCheckTimeoutExecution(step);
    }
    if (pauseMs !== null && pauseMs > remainingMs) {
      await this.timer.wait(remainingMs, signal);
      return toCheckTimeoutExecution(step);
    }
    const execution = await this.executeStep(
      { ...step, timeoutMs: Math.min(step.timeoutMs, remainingMs) },
      stepContext,
      signal,
    );
    const isTimedOutAtDeadline =
      execution.result.failure?.kind === MonitorFailureKind.timeout &&
      this.remainingMs(deadlineMs) <= 0;
    return isTimedOutAtDeadline ? toCheckTimeoutExecution(step) : execution;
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
   * Whether the step sits in a condition block whose `if` did not hold in this attempt (M17 design 2 §8.3): the
   * block's own step ran just before, so its result holds the outcome.
   */
  private isGuardUnmet(step: ILoadedStep, attempt: ICheckAttempt): boolean {
    const blockIndex = step.guard?.blockIndex;
    return (
      blockIndex !== undefined &&
      attempt.steps.find(({ index }) => index === blockIndex)?.condition?.isMet === false
    );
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

  /** The result of a check with no whole attempt: every step ends as `stepStatus`. */
  private toUnrunResult(
    check: ILoadedCheck,
    status: MonitorCheckStatus,
    stepStatus: MonitorStepStatus,
    startedMs: number,
  ): IMonitorCheckResult {
    return this.toCheckResult(check, {
      status,
      attempts: 0,
      durationMs: this.monotonicClock.nowMs() - startedMs,
      steps: check.steps.map((step) => toStepResult(step, stepStatus)),
    });
  }

  /**
   * The check's result; the transition fields keep their defaults. The check file's `description`, schedule and
   * `alerts:` names are copied when it has them (ruling R35), so the run history can show them.
   */
  private toCheckResult(
    check: ILoadedCheck,
    fields: Pick<IMonitorCheckResult, 'status' | 'attempts' | 'durationMs' | 'steps'>,
  ): IMonitorCheckResult {
    return {
      name: check.file.name,
      file: check.path,
      ...fields,
      maxAttempts: (check.file.retries ?? 0) + 1,
      recovered: false,
      missedRuns: 0,
      overlapSkipped: 0,
      ...toCheckFileFacts(check.file),
    };
  }
}
