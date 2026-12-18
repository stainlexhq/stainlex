import { formBodyPattern, formContentType } from '../constants/monitor-literal.constant.js';
import type { ILiteralCandidate } from '../interfaces/i-literal-candidate.js';
import type { IMonitorAssertionConfig } from '../interfaces/i-monitor-assertion-config.js';
import type { IMonitorConditionConfig } from '../interfaces/i-monitor-condition-config.js';
import type { IMonitorCheckFile } from '../interfaces/i-monitor-check-file.js';
import type { IMonitorEnvironmentConfig } from '../interfaces/i-monitor-environment-config.js';
import type { IMonitorEnvironmentsFile } from '../interfaces/i-monitor-environments-file.js';
import type { IMonitorRequestConfig } from '../interfaces/i-monitor-request-config.js';
import type { IMonitorStepConfig } from '../interfaces/i-monitor-step-config.js';
import type { IMonitorStepScriptsConfig } from '../interfaces/i-monitor-step-scripts-config.js';
import type { LiteralRewriterService } from './literal-rewriter.service.js';

/**
 * Walks every place of a check file and of `environments.yml` that can hold a literal, and puts each literal back
 * as a replacer returns it (design §11). The inputs are never changed: every level is copied.
 */
export class MonitorFileRewriterService {
  /**
   * @param literalRewriterService - finds the literals inside URLs, scripts and JSON values.
   */
  constructor(private readonly literalRewriterService: LiteralRewriterService) {}

  /**
   * Rewrites the literals of a check file, in file order.
   *
   * @param file - the check file.
   * @param replace - returns the text a literal is written as.
   * @returns a copy with `variables`; each step's request URL and path, headers, query, form, multipart values,
   *   `json` and `text` (pair by pair when form-encoded); `with`; string assertion values; and every script literal
   *   rewritten, a condition block's `if` and steps included. Each literal is named
   *   by its key, header, variable, parameter or part name, or `''` when it has none, and filed at its JSON Pointer
   *   segments.
   */
  rewriteCheck(
    file: IMonitorCheckFile,
    replace: (candidate: ILiteralCandidate) => string,
  ): IMonitorCheckFile {
    const rewritten: IMonitorCheckFile = { ...file };
    if (file.variables !== undefined) {
      rewritten.variables = this.rewriteMap(file.variables, ['variables'], replace);
    }
    rewritten.steps = file.steps.map((step, index) =>
      this.rewriteStep(step, ['steps', String(index)], replace),
    );
    return rewritten;
  }

  /**
   * Rewrites the literals of `environments.yml`, in file order.
   *
   * @param environments - the environments file.
   * @param replace - returns the text a literal is written as.
   * @returns a copy with each environment's `baseUrl` (as a URL), `variables` and `headers` rewritten.
   */
  rewriteEnvironments(
    environments: IMonitorEnvironmentsFile,
    replace: (candidate: ILiteralCandidate) => string,
  ): IMonitorEnvironmentsFile {
    return {
      ...environments,
      environments: Object.fromEntries(
        Object.entries(environments.environments).map(([name, environment]) => [
          name,
          this.rewriteEnvironment(environment, ['environments', name], replace),
        ]),
      ),
    };
  }

  private rewriteStep(
    step: IMonitorStepConfig,
    at: readonly string[],
    replace: (candidate: ILiteralCandidate) => string,
  ): IMonitorStepConfig {
    const rewritten: IMonitorStepConfig = { ...step };
    if (step.request !== undefined) {
      rewritten.request = this.rewriteRequest(step.request, [...at, 'request'], replace);
    }
    if (step.with !== undefined) {
      rewritten.with = this.literalRewriterService.rewriteRecord(
        step.with,
        [...at, 'with'],
        replace,
      );
    }
    if (step.assert !== undefined) {
      rewritten.assert = step.assert.map((assertion, index) =>
        this.rewriteAssertion(assertion, [...at, 'assert', String(index), 'value'], replace),
      );
    }
    if (step.scripts !== undefined) {
      rewritten.scripts = this.rewriteScripts(step.scripts, [...at, 'scripts'], replace);
    }
    if (step.variables !== undefined) {
      rewritten.variables = this.rewriteMap(step.variables, [...at, 'variables'], replace);
    }
    this.rewriteBlock(step, rewritten, at, replace);
    return rewritten;
  }

  /** Writes a condition block's rewritten `if` and steps into `rewritten`; nothing for any other step (M17). */
  private rewriteBlock(
    step: IMonitorStepConfig,
    rewritten: IMonitorStepConfig,
    at: readonly string[],
    replace: (candidate: ILiteralCandidate) => string,
  ): void {
    if (step.if !== undefined) {
      rewritten.if = this.rewriteCondition(step.if, [...at, 'if'], replace);
    }
    if (step.steps !== undefined) {
      rewritten.steps = step.steps.map((inner, index) =>
        this.rewriteStep(inner, [...at, 'steps', String(index)], replace),
      );
    }
  }

  private rewriteRequest(
    request: IMonitorRequestConfig,
    at: readonly string[],
    replace: (candidate: ILiteralCandidate) => string,
  ): IMonitorRequestConfig {
    const rewritten: IMonitorRequestConfig = { ...request };
    if (request.url !== undefined) {
      rewritten.url = this.literalRewriterService.rewriteUrl(request.url, [...at, 'url'], replace);
    }
    if (request.path !== undefined) {
      rewritten.path = this.literalRewriterService.rewriteUrl(
        request.path,
        [...at, 'path'],
        replace,
      );
    }
    if (request.headers !== undefined) {
      rewritten.headers = this.rewriteMap(request.headers, [...at, 'headers'], replace);
    }
    if (request.basicAuth !== undefined) {
      rewritten.basicAuth = {
        username: replace({
          name: 'username',
          value: request.basicAuth.username,
          segments: [...at, 'basicAuth', 'username'],
        }),
        password: replace({
          name: 'password',
          value: request.basicAuth.password,
          segments: [...at, 'basicAuth', 'password'],
        }),
      };
    }
    if (request.query !== undefined) {
      rewritten.query = this.rewriteMap(request.query, [...at, 'query'], replace);
    }
    if (request.form !== undefined) {
      rewritten.form = this.rewriteMap(request.form, [...at, 'form'], replace);
    }
    this.rewriteBodies(request, rewritten, at, replace);
    return rewritten;
  }

  /** The `json`, `text` and `multipart` bodies, written into `rewritten`. */
  private rewriteBodies(
    request: IMonitorRequestConfig,
    rewritten: IMonitorRequestConfig,
    at: readonly string[],
    replace: (candidate: ILiteralCandidate) => string,
  ): void {
    if (request.json !== undefined) {
      rewritten.json = this.literalRewriterService.rewriteJson(
        request.json,
        '',
        [...at, 'json'],
        replace,
      );
    }
    if (request.text !== undefined) {
      rewritten.text = this.isFormBody(request, request.text)
        ? this.literalRewriterService.rewriteForm(request.text, [...at, 'text'], replace)
        : replace({ name: '', value: request.text, segments: [...at, 'text'] });
    }
    if (request.multipart !== undefined) {
      rewritten.multipart = request.multipart.map((part, index) => ({
        ...part,
        value: replace({
          name: part.name,
          value: part.value,
          segments: [...at, 'multipart', String(index), 'value'],
        }),
      }));
    }
  }

  /** Whether a text body is form-encoded: shaped `name=value&…`, or sent with the form content type. */
  private isFormBody(request: IMonitorRequestConfig, text: string): boolean {
    return (
      formBodyPattern.test(text) ||
      Object.entries(request.headers ?? {}).some(
        ([name, value]) =>
          name.toLowerCase() === 'content-type' && value.toLowerCase().startsWith(formContentType),
      )
    );
  }

  /** A string `value` is named by the assertion's header `name`, or `''`; other values stay. */
  private rewriteAssertion(
    assertion: IMonitorAssertionConfig,
    segments: readonly string[],
    replace: (candidate: ILiteralCandidate) => string,
  ): IMonitorAssertionConfig {
    if (typeof assertion.value !== 'string') {
      return { ...assertion };
    }
    return {
      ...assertion,
      value: replace({ name: assertion.name ?? '', value: assertion.value, segments }),
    };
  }

  /** A condition block's `left` and a string `right`, each filed under `if` (M17). */
  private rewriteCondition(
    condition: IMonitorConditionConfig,
    at: readonly string[],
    replace: (candidate: ILiteralCandidate) => string,
  ): IMonitorConditionConfig {
    const left = replace({ name: '', value: condition.left, segments: [...at, 'left'] });
    if (typeof condition.right !== 'string') {
      return { ...condition, left };
    }
    const right = replace({ name: '', value: condition.right, segments: [...at, 'right'] });
    return { ...condition, left, right };
  }

  private rewriteScripts(
    scripts: IMonitorStepScriptsConfig,
    at: readonly string[],
    replace: (candidate: ILiteralCandidate) => string,
  ): IMonitorStepScriptsConfig {
    const rewritten: IMonitorStepScriptsConfig = { ...scripts };
    if (scripts.before !== undefined) {
      rewritten.before = this.literalRewriterService.rewriteScript(
        scripts.before,
        [...at, 'before'],
        replace,
      );
    }
    if (scripts.after !== undefined) {
      rewritten.after = this.literalRewriterService.rewriteScript(
        scripts.after,
        [...at, 'after'],
        replace,
      );
    }
    return rewritten;
  }

  private rewriteEnvironment(
    environment: IMonitorEnvironmentConfig,
    at: readonly string[],
    replace: (candidate: ILiteralCandidate) => string,
  ): IMonitorEnvironmentConfig {
    const rewritten: IMonitorEnvironmentConfig = { ...environment };
    if (environment.baseUrl !== undefined) {
      rewritten.baseUrl = this.literalRewriterService.rewriteUrl(
        environment.baseUrl,
        [...at, 'baseUrl'],
        replace,
      );
    }
    if (environment.variables !== undefined) {
      rewritten.variables = this.rewriteMap(environment.variables, [...at, 'variables'], replace);
    }
    if (environment.headers !== undefined) {
      rewritten.headers = this.rewriteMap(environment.headers, [...at, 'headers'], replace);
    }
    return rewritten;
  }

  private rewriteMap(
    map: Readonly<Record<string, string>>,
    at: readonly string[],
    replace: (candidate: ILiteralCandidate) => string,
  ): Record<string, string> {
    return Object.fromEntries(
      Object.entries(map).map(([name, value]) => [
        name,
        replace({ name, value, segments: [...at, name] }),
      ]),
    );
  }
}
