import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import { MonitorFailureKind } from '../enums/monitor-failure-kind.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IConditionEvidence } from '../interfaces/i-condition-evidence.js';
import type { ILoadedStep } from '../interfaces/i-loaded-step.js';
import type { IMonitorConditionConfig } from '../interfaces/i-monitor-condition-config.js';
import type { IMonitorStepResult } from '../interfaces/i-monitor-step-result.js';
import type { IStepContext } from '../interfaces/i-step-context.js';
import type { IStepExecution } from '../interfaces/i-step-execution.js';
import { ComparisonService } from './comparison.service.js';
import { SecretRedactionService } from './secret-redaction.service.js';
import { TemplateResolverService } from './template-resolver.service.js';

/** The code raised when a condition's template has no value (M17 appendix §E). */
const conditionUnresolvedCode = 'Monitor/ConditionUnresolved';

/**
 * Decides a condition block's `if` (F48, M17 design 2 §8.3): `left` and a string `right` are templated with the
 * attempt's variables, then compared by {@link ComparisonService}, the assertions' own, so a condition and an
 * assertion with the same operator always agree.
 */
export class ConditionEvaluatorService {
  constructor(
    private readonly comparison: ComparisonService = new ComparisonService(),
    private readonly templates: TemplateResolverService = new TemplateResolverService(),
    private readonly redactor: SecretRedactionService = new SecretRedactionService(),
  ) {}

  /**
   * Decides one condition block's own step.
   *
   * @remarks
   * The step passes with the condition's evidence whether the comparison held or not; whether the block's steps run
   * is the evidence's `isMet`. A `{{name}}` with no value fails the step as `unresolvedVariable`, as a request with a
   * missing variable fails, with `condition: null` and a `Monitor/ConditionUnresolved` Error. Every text is redacted.
   *
   * @param step - the block's own step.
   * @param condition - the block's `if`.
   * @param context - the attempt's variables at the block and the redaction set.
   * @returns the step's execution: no extraction, no exchange.
   */
  evaluate(
    step: ILoadedStep,
    condition: IMonitorConditionConfig,
    context: IStepContext,
  ): IStepExecution {
    const isRightTemplated = typeof condition.right === 'string';
    const resolvedLeft = this.templates.resolve(condition.left, context.scope);
    const resolvedRight = this.templates.resolve(
      typeof condition.right === 'string' ? condition.right : '',
      context.scope,
    );
    const unresolvedNames = [
      ...new Set([...resolvedLeft.unresolvedNames, ...resolvedRight.unresolvedNames]),
    ];
    if (unresolvedNames.length > 0) {
      return this.failUnresolved(step, unresolvedNames, context);
    }
    const expected = isRightTemplated ? resolvedRight.text : condition.right;
    const evidence: IConditionEvidence = {
      left: this.redactor.redact(resolvedLeft.text, context.redactionSet),
      right: this.describeRight(expected, context),
      is: condition.is,
      isMet: this.comparison.holds(condition.is, resolvedLeft.text, expected),
    };
    return this.toExecution(
      step,
      { status: MonitorStepStatus.passed, failure: null, condition: evidence },
      [],
    );
  }

  /** `right` as the evidence shows it: a string as resolved, any other value as JSON; `null` when there is none. */
  private describeRight(
    expected: IMonitorConditionConfig['right'],
    context: IStepContext,
  ): string | null {
    if (expected === undefined) {
      return null;
    }
    const text = typeof expected === 'string' ? expected : JSON.stringify(expected);
    return this.redactor.redact(text, context.redactionSet);
  }

  /** The block's step failed because its templates name variables with no value, with the Error beside it. */
  private failUnresolved(
    step: ILoadedStep,
    names: readonly string[],
    context: IStepContext,
  ): IStepExecution {
    const reason = `no value for ${names.join(', ')} in the condition`;
    const diagnostic: IDiagnostic = {
      code: conditionUnresolvedCode,
      severity: DiagnosticSeverity.error,
      message: this.redactor.redact(
        `Step ${step.index} ("${step.label}") has ${reason}, so its block cannot be decided. Extract or set the variable before the block.`,
        context.redactionSet,
      ),
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    };
    return this.toExecution(
      step,
      {
        status: MonitorStepStatus.failed,
        failure: { kind: MonitorFailureKind.unresolvedVariable, reason },
        condition: null,
      },
      [diagnostic],
    );
  }

  /** The block step's execution: its status, failure and evidence, and nothing a request would add. */
  private toExecution(
    step: ILoadedStep,
    fields: Pick<IMonitorStepResult, 'status' | 'failure' | 'condition'>,
    diagnostics: readonly IDiagnostic[],
  ): IStepExecution {
    return {
      result: {
        index: step.index,
        label: step.label,
        request: null,
        response: null,
        assertions: [],
        extracted: [],
        logLines: [],
        scriptsRun: 0,
        scriptsPassed: 0,
        ...fields,
      },
      extracted: {},
      diagnostics,
      exchange: null,
    };
  }
}
