import { isDeepStrictEqual } from 'node:util';

import type { JsonValue } from '@stainlex/config';

import type { IDriverCallOutcome } from '../interfaces/i-driver-call-outcome.js';
import type { IDriverError } from '../interfaces/i-driver-error.js';
import type { IDriverResponse } from '../interfaces/i-driver-response.js';
import type { IExpectedError } from '../interfaces/i-expected-error.js';
import type { IExpectedResponse } from '../interfaces/i-expected-response.js';
import type { IRecordedRequest } from '../interfaces/i-recorded-request.js';
import type { IScenarioOutcome } from '../interfaces/i-scenario-outcome.js';
import type { IValueMatcher } from '../interfaces/i-value-matcher.js';
import type { ValueMatcherService } from './value-matcher.service.js';

/** How a failure sentence names a target the SDK does not have. */
const missingTarget = 'a target the SDK does not have';

/**
 * Compares what each call ended in, as the driver reported it, against the scenario's expected
 * outcomes: the outcome half of the request-log comparison (unconfirmed name).
 *
 * @remarks
 * Each failure is one sentence that names the call (and run) and the field, such as
 * `call 0 error kind: expected 'timeout', got 'connection'`. The rules:
 * - an expected `result` (including `null`) is deep-equal JSON, with object key order ignored;
 * - an expected `resultText` matches a result that is a text, through the {@link ValueMatcherService} (M9 task 762);
 * - an expected `error` matches on `kind`, and on `status`, `requestID`, `errorClass` and `message`
 *   when given, the message through the {@link ValueMatcherService} (M2a client task 27). The target's
 *   class name is shape (F20 policy rule 5) and is never compared; `errorClass` is the neutral key
 *   the driver maps it to (M2a client task 31, F16 contract 1), so the status-to-class mapping is;
 * - an error where none was expected fails, and so does a result where an error was expected;
 * - an expected `response` compares the status, and its header matchers through the
 *   {@link ValueMatcherService}, with `sameAs` naming a recorded request;
 * - expected `runs` are compared entry by entry, recursively;
 * - a reported `missing` (the SDK's name map lacks the target, M2b task 66) passes only against an
 *   expected `missing`, and an expected `missing` fails a call that ran.
 */
export class OutcomeComparisonService {
  /**
   * @param valueMatcherService - evaluates the response header and error message matchers.
   */
  constructor(private readonly valueMatcherService: ValueMatcherService) {}

  /**
   * Compares every call's outcome.
   *
   * A count mismatch returns that one failure and stops, unlike the request half, which still compares
   * the overlap: outcomes are positional per call, so a missing or extra outcome is a driver fault that
   * shifts every later pairing, and comparing the overlap would only repeat that one cause.
   *
   * @param expected - the scenario's outcomes, one per call.
   * @param reported - the driver's outcomes, one per call.
   * @param recorded - the server's log, which response-header `sameAs` matchers read.
   * @returns one sentence per failure; empty when every outcome matches.
   */
  compare(
    expected: readonly IScenarioOutcome[],
    reported: readonly IDriverCallOutcome[],
    recorded: readonly IRecordedRequest[],
  ): string[] {
    if (expected.length !== reported.length) {
      return [`expected ${expected.length} outcomes, reported ${reported.length}`];
    }
    return expected.flatMap((outcome, callIndex) =>
      this.compareOutcome(`call ${callIndex}`, outcome, reported[callIndex] ?? {}, recorded),
    );
  }

  /** Compares one outcome, or one run of a concurrent call. */
  private compareOutcome(
    label: string,
    expected: IScenarioOutcome,
    reported: IDriverCallOutcome,
    recorded: readonly IRecordedRequest[],
  ): string[] {
    if (expected.missing === true || reported.missing === true) {
      return this.compareMissing(label, expected, reported);
    }
    const failures = this.compareErrorOrResult(label, expected, reported);
    if (expected.response !== undefined) {
      failures.push(...this.compareResponse(label, expected.response, reported.response, recorded));
    }
    if (expected.runs !== undefined) {
      failures.push(...this.compareRuns(label, expected.runs, reported.runs ?? [], recorded));
    }
    return failures;
  }

  /**
   * Compares an outcome where either side is `missing`: it passes only when both are.
   *
   * @param label - the call (and run) the sentence names.
   * @param expected - the scenario's outcome.
   * @param reported - the driver's outcome.
   * @returns no failure when both are `missing`, else one sentence naming what each side holds.
   */
  private compareMissing(
    label: string,
    expected: IScenarioOutcome,
    reported: IDriverCallOutcome,
  ): string[] {
    if (expected.missing === true && reported.missing === true) {
      return [];
    }
    if (reported.missing === true) {
      return [`${label}: expected ${this.renderExpected(expected)}, got ${missingTarget}`];
    }
    return [`${label}: expected ${missingTarget}, got ${this.renderReported(reported)}`];
  }

  /**
   * Names what an expected outcome asks for, for a sentence about a missing target.
   *
   * @param expected - the scenario's outcome, which is not `missing`.
   * @returns its error kind, its result as JSON, or that the call runs.
   */
  private renderExpected(expected: IScenarioOutcome): string {
    if (expected.error !== undefined) {
      return `a ${expected.error.kind} error`;
    }
    return expected.result === undefined ? 'the call to run' : JSON.stringify(expected.result);
  }

  /**
   * Names what a reported outcome holds, for a sentence that expected a missing target.
   *
   * @param reported - the driver's outcome, which is not `missing`.
   * @returns its error kind and message, or its result.
   */
  private renderReported(reported: IDriverCallOutcome): string {
    if (reported.error !== undefined) {
      return `a ${reported.error.kind} error ('${reported.error.message}')`;
    }
    return reported.result === undefined
      ? 'no result'
      : `the result ${JSON.stringify(reported.result)}`;
  }

  /** The error, or the absence of one, and then the result. */
  private compareErrorOrResult(
    label: string,
    expected: IScenarioOutcome,
    reported: IDriverCallOutcome,
  ): string[] {
    if (expected.error !== undefined) {
      return reported.error === undefined
        ? [
            `${label}: expected a ${expected.error.kind} error, got ${this.renderResult(reported.result)}`,
          ]
        : this.compareError(label, expected.error, reported.error);
    }
    if (reported.error !== undefined) {
      const { kind, message } = reported.error;
      return [`${label}: expected no error, got a ${kind} error ('${message}')`];
    }
    if (expected.result !== undefined && !isDeepStrictEqual(expected.result, reported.result)) {
      const got = reported.result === undefined ? 'no result' : JSON.stringify(reported.result);
      return [`${label} result: expected ${JSON.stringify(expected.result)}, got ${got}`];
    }
    return this.compareResultText(label, expected.resultText, reported.result);
  }

  /**
   * Checks a result that is a text against the scenario's matcher.
   *
   * @param label - the call (and run), for the failure sentence.
   * @param matcher - the matcher, or `undefined` when the scenario gives none.
   * @param result - the reported result.
   * @returns the one failure, or none.
   */
  private compareResultText(
    label: string,
    matcher: IValueMatcher | undefined,
    result: JsonValue | undefined,
  ): string[] {
    if (matcher === undefined) {
      return [];
    }
    if (typeof result !== 'string') {
      return [`${label} result: expected a text, got ${this.renderResult(result)}`];
    }
    const mismatch = this.valueMatcherService.describeMismatch(matcher, [result], []);
    return mismatch === null ? [] : [`${label} result text: ${mismatch}`];
  }

  /**
   * Kind, then status, request id, error class and message when the scenario gives them; never the
   * target's class name.
   */
  private compareError(label: string, expected: IExpectedError, reported: IDriverError): string[] {
    const failures: string[] = [];
    if (expected.kind !== reported.kind) {
      failures.push(`${label} error kind: expected '${expected.kind}', got '${reported.kind}'`);
    }
    if (expected.status !== undefined && expected.status !== reported.status) {
      const got = reported.status === null ? 'none' : String(reported.status);
      failures.push(`${label} error status: expected ${expected.status}, got ${got}`);
    }
    if (expected.requestID !== undefined && expected.requestID !== reported.requestID) {
      const got = reported.requestID === null ? 'none' : `'${reported.requestID}'`;
      failures.push(`${label} error requestID: expected '${expected.requestID}', got ${got}`);
    }
    return [
      ...failures,
      ...this.compareErrorClass(label, expected.errorClass, reported.errorClass),
      ...this.compareMessage(label, expected.message, reported.message),
    ];
  }

  /**
   * Checks an error's neutral class key (M2a client task 31, F16 contract 1).
   *
   * @param label - the call (and run), for the failure sentence.
   * @param expected - the expected key, or `undefined` when the scenario gives none.
   * @param reported - the key the driver reported, or `null` for an error that is not a status error.
   * @returns the one failure, or none.
   */
  private compareErrorClass(
    label: string,
    expected: string | undefined,
    reported: string | null,
  ): string[] {
    if (expected === undefined || expected === reported) {
      return [];
    }
    const got = reported === null ? 'none' : `'${reported}'`;
    return [`${label} error class: expected '${expected}', got ${got}`];
  }

  /**
   * Checks an error's message against the scenario's matcher, as the one value of a value list.
   *
   * @param label - the call (and run), for the failure sentence.
   * @param matcher - the expected message's matcher, or `undefined` when the scenario gives none.
   * @param message - the reported error's message.
   * @returns the one failure, or none.
   */
  private compareMessage(
    label: string,
    matcher: IValueMatcher | undefined,
    message: string,
  ): string[] {
    if (matcher === undefined) {
      return [];
    }
    const mismatch = this.valueMatcherService.describeMismatch(matcher, [message], []);
    return mismatch === null ? [] : [`${label} error message: ${mismatch}`];
  }

  /** The raw response's status and header matchers. */
  private compareResponse(
    label: string,
    expected: IExpectedResponse,
    reported: IDriverResponse | undefined,
    recorded: readonly IRecordedRequest[],
  ): string[] {
    if (reported === undefined) {
      return [`${label} response: expected status ${expected.status}, got no response`];
    }
    const failures: string[] = [];
    if (expected.status !== reported.status) {
      failures.push(
        `${label} response status: expected ${expected.status}, got ${reported.status}`,
      );
    }
    for (const [name, matcher] of Object.entries(expected.headers ?? {})) {
      const sameAsRequest = matcher.sameAs === undefined ? undefined : recorded[matcher.sameAs];
      const mismatch = this.valueMatcherService.describeMismatch(
        matcher,
        this.valueMatcherService.readHeaderValues(reported.headers, name),
        this.valueMatcherService.readHeaderValues(sameAsRequest?.headers, name),
      );
      if (mismatch !== null) {
        failures.push(`${label} response header ${name}: ${mismatch}`);
      }
    }
    return failures;
  }

  /** A concurrent call's runs, entry by entry. */
  private compareRuns(
    label: string,
    expected: readonly IScenarioOutcome[],
    reported: readonly IDriverCallOutcome[],
    recorded: readonly IRecordedRequest[],
  ): string[] {
    if (expected.length !== reported.length) {
      return [`${label}: expected ${expected.length} runs, reported ${reported.length}`];
    }
    return expected.flatMap((run, runIndex) =>
      this.compareOutcome(`${label} run ${runIndex}`, run, reported[runIndex] ?? {}, recorded),
    );
  }

  /** A reported result for the sentence that expected an error. */
  private renderResult(result: JsonValue | undefined): string {
    return result === undefined ? 'no error' : `the result ${JSON.stringify(result)}`;
  }
}
