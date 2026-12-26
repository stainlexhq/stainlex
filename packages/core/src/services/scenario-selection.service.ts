import {
  type ContractRow,
  type ILoadedScenario,
  type IScenarioResult,
  ScenarioOutcomeKind,
} from '@stainlex/conformance';

import { auditedContractRows } from '../constants/audited-contract-rows.constant.js';
import { coveringScenarioOutcomes } from '../constants/covering-scenario-outcomes.constant.js';
import { ScenarioPatternUnmatchedException } from '../exceptions/scenario-pattern-unmatched.exception.js';

/** The outcomes of a scenario excepted for the target, which neither cover nor uncover a row. */
const exceptedOutcomes: ReadonlySet<ScenarioOutcomeKind> = new Set([
  ScenarioOutcomeKind.notApplicable,
  ScenarioOutcomeKind.notWritten,
]);

/** Every character a regular expression gives a meaning to, which a scenario pattern escapes. */
const regExpSyntaxCharacters = /[.*+?^${}()|[\]\\]/g;

/**
 * Chooses the conformance scenarios a run takes, and audits the contract rows an unfiltered run
 * leaves uncovered (MB-14).
 *
 * @remarks
 * Moved out of `ConformanceRunnerService` unchanged (M4 task 326), so the runner keeps to its size
 * budget as it gains built-binary drivers.
 */
export class ScenarioSelectionService {
  /**
   * The scenarios any pattern matches, in their path order (MB-14).
   *
   * @param scenarios - every loaded scenario.
   * @param scenarioPatterns - the `--scenario` patterns: each is matched against `<row>/<id>` and
   *   `<id>`, `*` matching any run of characters except `/`.
   * @returns the matched scenarios, each once.
   * @throws ScenarioPatternUnmatchedException naming every pattern that matched nothing, each once,
   *   in the order given.
   */
  selectScenarios(
    scenarios: readonly ILoadedScenario[],
    scenarioPatterns: readonly string[],
  ): ILoadedScenario[] {
    // Keyed by pattern in the order given, so a repeated pattern is matched and reported once.
    const expressionsByPattern = new Map(
      scenarioPatterns.map((pattern): [string, RegExp] => [
        pattern,
        this.toPatternExpression(pattern),
      ]),
    );
    const isMatched = (expression: RegExp, loaded: ILoadedScenario): boolean =>
      expression.test(`${loaded.row}/${loaded.id}`) || expression.test(loaded.id);
    const unmatchedPatterns = [...expressionsByPattern]
      .filter(([, expression]) => !scenarios.some((loaded) => isMatched(expression, loaded)))
      .map(([pattern]) => pattern);
    if (unmatchedPatterns.length > 0) {
      throw new ScenarioPatternUnmatchedException(unmatchedPatterns);
    }
    const expressions = [...expressionsByPattern.values()];
    return scenarios.filter((loaded) =>
      expressions.some((expression) => isMatched(expression, loaded)),
    );
  }

  /**
   * The audited rows with no passing result, in `ContractRow` order (MB-14), but the excepted ones.
   *
   * @param results - the run's results.
   * @returns the rows of `auditedContractRows` that no `pass` or `divergence` result covers and
   *   that {@link listExceptedRows} does not list.
   */
  listUncoveredRows(results: readonly IScenarioResult[]): ContractRow[] {
    const coveredRows = this.listCoveredRows(results);
    const exceptedRows = new Set(this.listExceptedRows(results));
    return auditedContractRows.filter((row) => !coveredRows.has(row) && !exceptedRows.has(row));
  }

  /**
   * The audited rows whose every result is excepted for the target, in `ContractRow` order (M5 task
   * 401): they have at least one result, and each is `notApplicable` or `notWritten`.
   *
   * @remarks
   * None when no audited row is covered: a run that checked nothing excuses nothing, so an exception that is too wide
   * cannot make it pass.
   *
   * @param results - the run's results.
   * @returns those rows of `auditedContractRows`.
   */
  listExceptedRows(results: readonly IScenarioResult[]): ContractRow[] {
    const coveredRows = this.listCoveredRows(results);
    if (!auditedContractRows.some((row) => coveredRows.has(row))) {
      return [];
    }
    return auditedContractRows.filter((row) => {
      const rowResults = results.filter((result) => result.row === row);
      return (
        rowResults.length > 0 && rowResults.every(({ outcome }) => exceptedOutcomes.has(outcome))
      );
    });
  }

  /** The rows a `pass` or a `divergence` result covers. */
  private listCoveredRows(results: readonly IScenarioResult[]): Set<ContractRow> {
    return new Set(
      results.filter(({ outcome }) => coveringScenarioOutcomes.has(outcome)).map(({ row }) => row),
    );
  }

  /**
   * The whole-string expression of one pattern: every character literal except `*`, which matches
   * any run of characters except `/`.
   */
  private toPatternExpression(pattern: string): RegExp {
    const literalParts = pattern
      .split('*')
      .map((part) => part.replace(regExpSyntaxCharacters, '\\$&'));
    return new RegExp(`^${literalParts.join('[^/]*')}$`);
  }
}
