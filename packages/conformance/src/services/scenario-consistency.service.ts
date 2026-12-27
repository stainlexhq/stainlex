import { isJsonArray, isJsonObject, type JsonValue } from '@stainlex/config';

import { CallMode } from '../enums/call-mode.enum.js';
import { ScriptedAction } from '../enums/scripted-action.enum.js';
import {
  resolveNodePosition,
  toNodePointer,
} from '../constants/scenario-node-position.constant.js';
import { matcherPatternFlags } from '../constants/scenario-patterns.constant.js';
import { partMatcherFields } from '../constants/part-matcher-fields.constant.js';
import { ScenarioInvalidException } from '../exceptions/scenario-invalid.exception.js';
import type { IMatcherSite } from '../interfaces/i-matcher-site.js';
import type { IScenarioCall } from '../interfaces/i-scenario-call.js';
import type { IScenarioExpectation } from '../interfaces/i-scenario-expectation.js';
import type { IScenarioOutcome } from '../interfaces/i-scenario-outcome.js';
import type { IScenarioSource } from '../interfaces/i-scenario-source.js';
import type { IScriptedRoute } from '../interfaces/i-scripted-route.js';

/** The matcher maps of an expected request. */
const requestMatcherParts = ['headers', 'query'] as const;
/** The two request indices of a gap. */
const gapEnds = ['from', 'to'] as const;

/**
 * The scenario checks that span more than one node, run after the schema has passed: an expectation
 * must agree with the calls it describes and with its own request list.
 *
 * @remarks
 * Each refusal is a {@link ScenarioInvalidException} at the node it is about. The checks are:
 * - one outcome per call;
 * - `runs` exactly for a `concurrent` call, with `concurrency` entries, and never inside a run;
 * - `response` only for a `withResponse` call, and never inside a run;
 * - every `sameAs` (request headers and query, expected response headers) and every gap end below
 *   the number of expected requests;
 * - every `pattern` compiles with {@link matcherPatternFlags}, multipart part matchers and an expected
 *   error's `message` included (M2a client task 27);
 * - every `$file` is a top-level `args` value, and no two share a `name`, case aside
 *   ({@link ScenarioConsistencyService.assertFileArguments});
 * - every `binary.hangAfterBytes` is below its `size`
 *   ({@link ScenarioConsistencyService.assertBinaryResponses}).
 *
 * The divergence and target exception checks are `TargetEntryConsistencyService`'s (M5 task 402).
 *
 * A matcher inside a run of a concurrent call is not listed, as before.
 */
export class ScenarioConsistencyService {
  /**
   * Checks one expectation: the scenario's own, or a divergence's.
   *
   * @param source - the parsed scenario file, to locate a refusal.
   * @param calls - the scenario's calls.
   * @param expectation - the expectation to check.
   * @param segments - the expectation's node, such as `['expect']`.
   * @throws ScenarioInvalidException at the first node, in the order above, that breaks a rule.
   */
  assertExpectation(
    source: IScenarioSource,
    calls: readonly IScenarioCall[],
    expectation: IScenarioExpectation,
    segments: readonly string[],
  ): void {
    const { outcomes } = expectation;
    if (outcomes.length !== calls.length) {
      const outcomesSegments = [...segments, 'outcomes'];
      const reason = `${toNodePointer(outcomesSegments)} has ${outcomes.length} entries for ${calls.length} calls`;
      this.refuse(source, outcomesSegments, reason);
    }
    outcomes.forEach((outcome, callIndex) => {
      const outcomeSegments = [...segments, 'outcomes', String(callIndex)];
      this.assertOutcomeShape(source, calls[callIndex]?.mode, outcome, outcomeSegments);
      (outcome.runs ?? []).forEach((run, runIndex) => {
        this.assertOutcomeShape(source, null, run, [...outcomeSegments, 'runs', String(runIndex)]);
      });
      this.assertRunCount(source, calls[callIndex], outcome, outcomeSegments);
    });
    for (const site of this.listMatcherSites(expectation, segments)) {
      this.assertMatcher(source, site, expectation.requests.length);
    }
    (expectation.gaps ?? []).forEach((gap, gapIndex) => {
      for (const end of gapEnds) {
        const endSegments = [...segments, 'gaps', String(gapIndex), end];
        this.assertIndexInBounds(source, gap[end], endSegments, expectation.requests.length);
      }
    });
  }

  /**
   * Checks the calls' file arguments: each sits at the top level of `args`, and no two share a name.
   *
   * @remarks
   * Only a top-level `args` value is written to `runs/<key>/files/<name>` and rewritten for the
   * driver, so a `$file` deeper in a value could never run as written (P1). Names are compared without
   * regard to case, because two names that differ only in case are one file on a case-insensitive
   * file system, and two writes to one file at once leave its bytes undefined (P3).
   *
   * @param source - the parsed scenario file, to locate a refusal.
   * @param calls - the scenario's calls, already valid against the schema.
   * @throws ScenarioInvalidException at a nested `$file` key, or at the second use's `name`, naming
   *   the first.
   */
  assertFileArguments(source: IScenarioSource, calls: readonly IScenarioCall[]): void {
    const pointerByName = new Map<string, string>();
    calls.forEach((call, callIndex) => {
      for (const [argumentName, value] of Object.entries(call.args ?? {})) {
        const argumentSegments = ['calls', String(callIndex), 'args', argumentName];
        const file = isJsonObject(value) ? value.$file : undefined;
        if (!isJsonObject(file)) {
          this.refuseNestedFileArgument(source, value, argumentSegments);
          continue;
        }
        // The schema has made `name` a string on every file argument.
        const name = typeof file.name === 'string' ? file.name : '';
        const segments = [...argumentSegments, '$file', 'name'];
        const earlierPointer = pointerByName.get(name.toLowerCase());
        if (earlierPointer !== undefined) {
          this.refuse(
            source,
            segments,
            `${toNodePointer(segments)} '${name}' is also ${earlierPointer}`,
          );
        }
        pointerByName.set(name.toLowerCase(), toNodePointer(segments));
      }
    });
  }

  /**
   * Checks every `binary` answer stops before its end when it hangs.
   *
   * @remarks
   * `hangAfterBytes` at or past `size` would write the whole body and then never end it, which no
   * scenario means; a whole body is scripted without `hangAfterBytes`.
   *
   * @param source - the parsed scenario file, to locate a refusal.
   * @param routes - the scenario's routes, or a divergence's, already valid against the schema.
   * @param routesSegments - the node of `routes`: `['routes']`, or a divergence's.
   * @throws ScenarioInvalidException at the first `hangAfterBytes` not below its `size`.
   */
  assertBinaryResponses(
    source: IScenarioSource,
    routes: readonly IScriptedRoute[],
    routesSegments: readonly string[],
  ): void {
    routes.forEach((route, routeIndex) => {
      route.responses.forEach((response, responseIndex) => {
        const { binary } = response;
        if (binary?.hangAfterBytes === undefined || binary.hangAfterBytes < binary.size) {
          return;
        }
        const segments = [
          ...routesSegments,
          String(routeIndex),
          'responses',
          String(responseIndex),
        ];
        const hangSegments = [...segments, 'binary', 'hangAfterBytes'];
        const reason = `${toNodePointer(hangSegments)} ${binary.hangAfterBytes} is not below size ${binary.size}`;
        this.refuse(source, hangSegments, reason);
      });
    });
  }

  /**
   * Refuses a route that holds a `webSocket` response but is not a `GET`: only a `GET` upgrade can draw
   * it, so on any other method it would be drawn by a request `ws` rejects, and the log would claim a
   * session that never opened.
   *
   * @param source - the parsed scenario file, to locate a refusal.
   * @param routes - the scenario's routes, or a divergence's.
   * @param routesSegments - the node of `routes`: `['routes']`, or a divergence's.
   * @throws ScenarioInvalidException at the first such route's `method`.
   */
  assertWebSocketRoutes(
    source: IScenarioSource,
    routes: readonly IScriptedRoute[],
    routesSegments: readonly string[],
  ): void {
    routes.forEach((route, routeIndex) => {
      const responseIndex = route.responses.findIndex(
        (response) => response.action === ScriptedAction.webSocket,
      );
      if (responseIndex === -1 || route.method.toUpperCase() === 'GET') {
        return;
      }
      const methodSegments = [...routesSegments, String(routeIndex), 'method'];
      const responsePointer = toNodePointer([
        ...routesSegments,
        String(routeIndex),
        'responses',
        String(responseIndex),
      ]);
      const reason = `${toNodePointer(methodSegments)} '${route.method}' must be GET, because ${responsePointer} is a webSocket action`;
      this.refuse(source, methodSegments, reason);
    });
  }

  /**
   * Refuses the first `$file` key anywhere inside an `args` value that is not itself a file argument.
   *
   * @param source - the parsed scenario file, to locate a refusal.
   * @param value - the value, or a value nested in it.
   * @param segments - the value's node.
   */
  private refuseNestedFileArgument(
    source: IScenarioSource,
    value: JsonValue,
    segments: readonly string[],
  ): void {
    if (isJsonObject(value) && value.$file !== undefined) {
      const fileSegments = [...segments, '$file'];
      this.refuse(
        source,
        fileSegments,
        `${toNodePointer(fileSegments)} is only allowed as a top-level args value`,
      );
    }
    const children: Array<[string, JsonValue]> = isJsonObject(value)
      ? Object.entries(value)
      : isJsonArray(value)
        ? value.map((item, index) => [String(index), item])
        : [];
    for (const [key, child] of children) {
      this.refuseNestedFileArgument(source, child, [...segments, key]);
    }
  }

  /**
   * `runs` only for a `concurrent` call and `response` only for a `withResponse` call.
   *
   * @param mode - the call's mode, or `null` for a run, which allows neither.
   */
  private assertOutcomeShape(
    source: IScenarioSource,
    mode: CallMode | null | undefined,
    outcome: IScenarioOutcome,
    segments: readonly string[],
  ): void {
    const pointer = toNodePointer(segments);
    if (mode !== CallMode.concurrent && outcome.runs !== undefined) {
      this.refuse(source, [...segments, 'runs'], `${pointer}/runs is only for a concurrent call`);
    }
    const hasResponse = mode === CallMode.withResponse || mode === CallMode.mcpHttpRequest;
    if (!hasResponse && outcome.response !== undefined) {
      const reason = `${pointer}/response is only for a withResponse or mcpHttpRequest call`;
      this.refuse(source, [...segments, 'response'], reason);
    }
  }

  /**
   * A `concurrent` call's outcome has exactly `concurrency` runs, unless it expects a target the SDK
   * does not have (`missing`), which ran nothing and so has no runs.
   */
  private assertRunCount(
    source: IScenarioSource,
    call: IScenarioCall | undefined,
    outcome: IScenarioOutcome,
    segments: readonly string[],
  ): void {
    const expectsRuns = call?.mode === CallMode.concurrent && outcome.missing !== true;
    if (expectsRuns && outcome.runs?.length !== call.concurrency) {
      const reason = `${toNodePointer(segments)} needs ${String(call.concurrency)} runs for a concurrent call`;
      this.refuse(source, segments, reason);
    }
  }

  /**
   * Every value matcher of an expectation, with its node: the request matchers, the response header
   * matchers, then the error message matchers.
   */
  private listMatcherSites(
    expectation: IScenarioExpectation,
    segments: readonly string[],
  ): IMatcherSite[] {
    const requestSites = expectation.requests.flatMap((request, requestIndex) =>
      requestMatcherParts.flatMap((part) =>
        Object.entries(request[part] ?? {}).map(([name, matcher]) => ({
          segments: [...segments, 'requests', String(requestIndex), part, name],
          matcher,
        })),
      ),
    );
    const partSites = expectation.requests.flatMap((request, requestIndex) =>
      (request.body?.multipart ?? []).flatMap((part, partIndex) =>
        partMatcherFields.flatMap((field) => {
          const matcher = part[field];
          const partSegments = ['requests', String(requestIndex), 'body', 'multipart'];
          return matcher === undefined
            ? []
            : [{ segments: [...segments, ...partSegments, String(partIndex), field], matcher }];
        }),
      ),
    );
    const responseSites = expectation.outcomes.flatMap((outcome, outcomeIndex) =>
      Object.entries(outcome.response?.headers ?? {}).map(([name, matcher]) => ({
        segments: [...segments, 'outcomes', String(outcomeIndex), 'response', 'headers', name],
        matcher,
      })),
    );
    const messageSites = expectation.outcomes.flatMap((outcome, outcomeIndex) =>
      outcome.error?.message === undefined
        ? []
        : [
            {
              segments: [...segments, 'outcomes', String(outcomeIndex), 'error', 'message'],
              matcher: outcome.error.message,
            },
          ],
    );
    const resultTextSites = expectation.outcomes.flatMap(({ resultText }, outcomeIndex) =>
      resultText === undefined
        ? []
        : [
            {
              segments: [...segments, 'outcomes', String(outcomeIndex), 'resultText'],
              matcher: resultText,
            },
          ],
    );
    return [...requestSites, ...partSites, ...responseSites, ...messageSites, ...resultTextSites];
  }

  /** A matcher's `sameAs` names an expected request, and its `pattern` compiles. */
  private assertMatcher(source: IScenarioSource, site: IMatcherSite, requestCount: number): void {
    const { matcher, segments } = site;
    this.assertIndexInBounds(source, matcher.sameAs, [...segments, 'sameAs'], requestCount);
    if (matcher.pattern === undefined) {
      return;
    }
    try {
      new RegExp(matcher.pattern, matcherPatternFlags);
    } catch {
      const patternSegments = [...segments, 'pattern'];
      const reason = `${toNodePointer(patternSegments)} is not a valid regular expression`;
      this.refuse(source, patternSegments, reason);
    }
  }

  /** Refuses a request index at or past the number of expected requests. */
  private assertIndexInBounds(
    source: IScenarioSource,
    requestIndex: number | undefined,
    segments: readonly string[],
    requestCount: number,
  ): void {
    if (requestIndex !== undefined && requestIndex >= requestCount) {
      const reason = `${toNodePointer(segments)} ${requestIndex} is not below the ${requestCount} expected requests`;
      this.refuse(source, segments, reason);
    }
  }

  /** Throws at the node `segments` names, or its nearest present ancestor. */
  private refuse(source: IScenarioSource, segments: readonly string[], reason: string): never {
    throw new ScenarioInvalidException(resolveNodePosition(source, segments), reason);
  }
}
