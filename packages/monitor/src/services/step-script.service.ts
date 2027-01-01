import { DomainException } from '@stainlex/diagnostics';

import { httpStatusText } from '../constants/http-status-text.constant.js';
import { scriptTimeoutMs } from '../constants/script-sandbox.constant.js';
import { MonitorFailureKind } from '../enums/monitor-failure-kind.enum.js';
import { ScriptPhase } from '../enums/script-phase.enum.js';
import type { ILoadedStep } from '../interfaces/i-loaded-step.js';
import type { IMonitorHttpExchange } from '../interfaces/i-monitor-http-exchange.js';
import type { IMonitorHttpRequest } from '../interfaces/i-monitor-http-request.js';
import type { IRedactionSet } from '../interfaces/i-redaction-set.js';
import type { IScriptContext } from '../interfaces/i-script-context.js';
import type { IScriptRequestView } from '../interfaces/i-script-request-view.js';
import type { IScriptResponseView } from '../interfaces/i-script-response-view.js';
import type { IScriptRunOutcome } from '../interfaces/i-script-run-outcome.js';
import type { IStepContext } from '../interfaces/i-step-context.js';
import type { IStepScriptOutcome } from '../interfaces/i-step-script-outcome.js';
import type { IVariableScope } from '../interfaces/i-variable-scope.js';
import type { IScriptSandbox } from '../ports/script-sandbox.port.js';
import { formContentType } from './request-builder.service.js';
import { SecretRedactionService } from './secret-redaction.service.js';
import { TemplateResolverService } from './template-resolver.service.js';

/** What a JavaScript string literal cannot hold as is: a quote, a backslash, `${`, a line break or a control. */
const stringLiteralSpecialPattern = /[\\'"`\u2028\u2029\p{Cc}]|\$\{/gu;

/** The characters escaped with a backslash in front rather than as `\uXXXX`. */
const stringLiteralQuotePattern = /^[\\'"`]$/u;

/**
 * Runs a step's before and after scripts in the sandbox and turns what they return into step evidence (F48, design
 * §10, task 959).
 *
 * @remarks
 * Before a script runs, each `{{env.NAME}}` in its source is resolved from the environment (the Runscope importer
 * writes secrets that way, task 955), its value escaped for a JavaScript string literal so the script sees exactly
 * that value and none of it runs as code; a `{{name}}` stays as written, for the script to read through `variables`. The
 * script may reach only the check's own hosts (`IStepContext.allowedHosts`) and runs for at most
 * {@link scriptTimeoutMs}, cut to the step's timeout. Its assertion texts, log lines and failure reason are redacted
 * with the run's redaction set before they leave this service. A missing Deno (or any other `DomainException` the
 * sandbox raises) fails the script with that exception's message, which names `stainlex monitor setup`, and never stops the
 * run.
 */
export class StepScriptService {
  /**
   * @param sandbox - runs one script.
   * @param templates - resolves `{{env.NAME}}` in a script's source and in environment variables.
   * @param redactor - removes secrets from what the script returns.
   */
  constructor(
    private readonly sandbox: IScriptSandbox,
    private readonly templates: TemplateResolverService = new TemplateResolverService(),
    private readonly redactor: SecretRedactionService = new SecretRedactionService(),
  ) {}

  /**
   * Runs the step's `before` script over the built request.
   *
   * @param step - the step, whose `scripts.before` is set.
   * @param request - the request as built from the current variables.
   * @param context - the variables, allowed hosts and redaction set.
   * @returns the variables the script set, its assertions and log lines, or its failure, redacted.
   */
  runBefore(
    step: ILoadedStep,
    request: IMonitorHttpRequest,
    context: IStepContext,
  ): Promise<IStepScriptOutcome> {
    const scriptContext = {
      request: this.toRequestView(request),
      response: null,
      variables: this.listVariables(context.scope),
    };
    return this.run(step, ScriptPhase.before, scriptContext, context);
  }

  /**
   * Runs the step's `after` script over the request sent and the response received.
   *
   * @param step - the step, whose `scripts.after` is set.
   * @param request - the request as sent.
   * @param exchange - the response that arrived.
   * @param context - the variables (this step's extractions included), allowed hosts and redaction set.
   * @returns the variables the script set, its assertions and log lines, or its failure, redacted.
   */
  runAfter(
    step: ILoadedStep,
    request: IMonitorHttpRequest,
    exchange: IMonitorHttpExchange,
    context: IStepContext,
  ): Promise<IStepScriptOutcome> {
    const scriptContext = {
      request: this.toRequestView(request),
      response: this.toResponseView(exchange),
      variables: this.listVariables(context.scope),
    };
    return this.run(step, ScriptPhase.after, scriptContext, context);
  }

  /** Runs one script in the sandbox; a `DomainException` it raises (a missing Deno) is the script's failure. */
  private async run(
    step: ILoadedStep,
    phase: ScriptPhase,
    scriptContext: IScriptContext,
    context: IStepContext,
  ): Promise<IStepScriptOutcome> {
    const source = this.resolveEnvironmentReads(
      step.config.scripts?.[phase] ?? '',
      this.escapeEnvironment(context.scope.environment),
    );
    let outcome: IScriptRunOutcome;
    try {
      outcome = await this.sandbox.runScript({
        source,
        phase,
        allowedHosts: [...context.allowedHosts],
        context: scriptContext,
        timeoutMs: Math.min(scriptTimeoutMs, step.timeoutMs),
        deadlineMs: step.timeoutMs,
      });
    } catch (error) {
      if (!(error instanceof DomainException)) {
        throw error;
      }
      outcome = {
        variables: scriptContext.variables,
        assertions: [],
        logLines: [],
        failure: { kind: MonitorFailureKind.script, reason: error.message },
      };
    }
    return this.toStepOutcome(outcome, scriptContext.variables, context.redactionSet);
  }

  /**
   * Every variable a template could read, by the resolver's precedence: built-ins, then the environment's, then the
   * check's (the `{{env.NAME}}` reads of both resolved), then extracted values.
   */
  private listVariables(scope: IVariableScope): Record<string, string> {
    const written = { ...scope.environmentVariables, ...scope.checkVariables };
    const resolved = Object.fromEntries(
      Object.entries(written).map(([name, value]) => [
        name,
        this.resolveEnvironmentReads(value, scope.environment),
      ]),
    );
    return {
      ...scope.builtIns,
      ...resolved,
      ...scope.extracted,
    };
  }

  /** A text with its `{{env.NAME}}` reads resolved; a `{{name}}` reads no source here, so it stays as written. */
  private resolveEnvironmentReads(
    text: string,
    environment: Readonly<Record<string, string>>,
  ): string {
    return this.templates.resolve(text, {
      builtIns: {},
      environmentVariables: {},
      checkVariables: {},
      extracted: {},
      environment,
    }).text;
  }

  /**
   * The environment with every value escaped for a JavaScript string literal, so a `{{env.NAME}}` resolved into
   * script source decodes to exactly the original value inside `'…'`, `"…"` or a template literal, and no part of it
   * runs as code. This is the one escape routine for every substitution into script source.
   */
  private escapeEnvironment(environment: Readonly<Record<string, string>>): Record<string, string> {
    return Object.fromEntries(
      Object.entries(environment).map(([name, value]) => [
        name,
        this.escapeForStringLiteral(value),
      ]),
    );
  }

  /**
   * Escapes a value for any JavaScript string literal: a backslash, `'`, `"` and the backtick get a backslash in
   * front, `${` becomes `\${`, and CR, LF, U+2028, U+2029 and every other control character become `\uXXXX`.
   */
  private escapeForStringLiteral(value: string): string {
    return value.replace(stringLiteralSpecialPattern, (special) => {
      if (special.length > 1 || stringLiteralQuotePattern.test(special)) {
        return `\\${special}`;
      }
      return `\\u${(special.codePointAt(0) ?? 0).toString(16).padStart(4, '0')}`;
    });
  }

  /** The sandbox's outcome as step evidence: only the variables it changed, every text redacted. */
  private toStepOutcome(
    outcome: IScriptRunOutcome,
    givenVariables: Readonly<Record<string, string>>,
    redactionSet: IRedactionSet,
  ): IStepScriptOutcome {
    const redact = (text: string): string => this.redactor.redact(text, redactionSet);
    const { failure } = outcome;
    return {
      setVariables: Object.fromEntries(
        Object.entries(outcome.variables).filter(([name, value]) => givenVariables[name] !== value),
      ),
      assertions: outcome.assertions.map((assertion) => ({
        description: redact(assertion.description),
        status: assertion.status,
        expected: redact(assertion.expected),
        actual: redact(assertion.actual),
      })),
      logLines: outcome.logLines.map(redact),
      failure: failure === null ? null : { kind: failure.kind, reason: redact(failure.reason) },
    };
  }

  /** The request as the shim's `request` shows it; a form body is also split into `form`. */
  private toRequestView(request: IMonitorHttpRequest): IScriptRequestView {
    const url = new URL(request.url);
    const body = request.body === null ? '' : new TextDecoder().decode(request.body);
    const isForm = request.headers['content-type']?.startsWith(formContentType) === true;
    return {
      body,
      form: isForm ? this.toMultiMap(new URLSearchParams(body)) : {},
      headers: this.toHeaderLists(request.headers),
      host: url.hostname,
      method: request.method,
      params: this.toMultiMap(url.searchParams),
      path: url.pathname,
      scheme: url.protocol.replace(/:$/u, ''),
      sizeBytes: request.body?.byteLength ?? 0,
      url: request.url,
    };
  }

  /** The response as the shim's `response` shows it; the reason phrase is the status code's standard one. */
  private toResponseView(exchange: IMonitorHttpExchange): IScriptResponseView {
    return {
      body: new TextDecoder().decode(exchange.body),
      headers: this.toHeaderLists(exchange.headers),
      reason: httpStatusText[exchange.status] ?? '',
      responseTimeMs: exchange.timeMs,
      sizeBytes: exchange.body.byteLength,
      status: exchange.status,
    };
  }

  /** Query or form parameters, each name's values in order. */
  private toMultiMap(parameters: URLSearchParams): Record<string, string[]> {
    const lists: Record<string, string[]> = {};
    for (const [name, value] of parameters) {
      (lists[name] ??= []).push(value);
    }
    return lists;
  }

  /** Headers with each value in a one-item list, as Runscope's multi-valued maps hold them. */
  private toHeaderLists(headers: Readonly<Record<string, string>>): Record<string, string[]> {
    return Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, [value]]));
  }
}
