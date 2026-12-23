import type { IParsedYaml } from '@stainlex/source-positions';

import { defaultStepTimeoutMs } from '../constants/monitor-defaults.constant.js';
import type { ICheckUseExpansion } from '../interfaces/i-check-use-expansion.js';
import type { ICheckUseFailure } from '../interfaces/i-check-use-failure.js';
import type { ICheckUseProblem } from '../interfaces/i-check-use-problem.js';
import type { ILoadedCheck } from '../interfaces/i-loaded-check.js';
import type { ILoadedSchedule } from '../interfaces/i-loaded-schedule.js';
import type { ILoadedStep } from '../interfaces/i-loaded-step.js';
import type { ILoadedStepGuard } from '../interfaces/i-loaded-step-guard.js';
import type { IMonitorCheckFile } from '../interfaces/i-monitor-check-file.js';
import type { IMonitorEnvironmentsFile } from '../interfaces/i-monitor-environments-file.js';
import type { IMonitorSettingsFile } from '../interfaces/i-monitor-settings-file.js';
import type { IMonitorStepConfig } from '../interfaces/i-monitor-step-config.js';
import type { CheckEnvironmentNameService } from './check-environment-name.service.js';
import type { DurationParserService } from './duration-parser.service.js';

/** Builds the loaded form of a validated check file (appendix 2 §J.1). */
export class LoadedCheckBuilderService {
  /**
   * @param durationParserService - reads `schedule.every`.
   * @param checkEnvironmentNameService - lists the environment names the check reads.
   */
  constructor(
    private readonly durationParserService: DurationParserService,
    private readonly checkEnvironmentNameService: CheckEnvironmentNameService,
  ) {}

  /**
   * Builds one loaded check.
   *
   * @param path - the file's path.
   * @param positions - the parsed file.
   * @param file - the validated document, with no Error.
   * @returns the check with its schedule, steps (numbered from 1, labelled, with their timeouts) and env names.
   */
  build(path: string, positions: IParsedYaml, file: IMonitorCheckFile): ILoadedCheck {
    return {
      file,
      path,
      positions,
      environmentNames: this.checkEnvironmentNameService.collect(file),
      schedule: this.buildSchedule(file),
      steps: file.steps.map((config, position) => this.buildStep(file, config, position)),
    };
  }

  /**
   * Replaces every `use` step with the steps of the check it names, recursively, and numbers the steps again
   * (F48, 2026-12-12).
   *
   * @remarks
   * The used steps keep their own configuration and timeout; each label is prefixed with the used check's name,
   * `login / POST /token`. A condition block is flattened the same way (M17): its own step, then its inner steps, each
   * carrying the block's guard. A check's environment names gain those of every check it uses, so its pre-flight asks for
   * all of them. A check is left out when a `use` names no check given here, or the uses run in a cycle.
   *
   * @param checks - every check that loaded without an Error, names distinct.
   * @returns the expanded checks in the order given, and one failure per check left out.
   */
  expandUses(checks: readonly ILoadedCheck[]): ICheckUseExpansion {
    const byName = new Map(checks.map((check) => [check.file.name, check]));
    const expansion: ICheckUseExpansion = { checks: [], failures: [] };
    for (const check of checks) {
      const expanded = this.expandCheck(check, byName);
      if ('isCycle' in expanded) {
        expansion.failures.push(expanded);
      } else {
        expansion.checks.push(expanded);
      }
    }
    return expansion;
  }

  /**
   * Lists the environment variables an environments file and a settings file read.
   *
   * @param environments - the validated environments file, or `null` when the directory has none.
   * @param settings - the validated `config.yml`; `{}` when the directory has none.
   * @returns the names without repeats, sorted.
   */
  buildEnvironmentNames(
    environments: IMonitorEnvironmentsFile | null,
    settings: IMonitorSettingsFile,
  ): string[] {
    return [
      ...new Set([
        ...this.checkEnvironmentNameService.collectFromEnvironments(environments),
        ...this.checkEnvironmentNameService.collectFromSettings(settings),
      ]),
    ].sort();
  }

  /**
   * One check with its `use` steps expanded, or the failure of its first `use` that cannot be.
   *
   * @param check - the check, as built (one step per `file.steps` entry).
   * @param byName - every check by name.
   * @returns the expanded check, or the failure at that step's position.
   */
  private expandCheck(
    check: ILoadedCheck,
    byName: ReadonlyMap<string, ILoadedCheck>,
  ): ILoadedCheck | ICheckUseFailure {
    const used = new Set<ILoadedCheck>();
    const steps: ILoadedStep[] = [];
    for (const [position, step] of check.steps.entries()) {
      const resolved = this.resolveStep(step, byName, [check.file.name], used);
      if (!Array.isArray(resolved)) {
        return { ...resolved, check, position };
      }
      steps.push(...resolved);
    }
    return this.withExpandedSteps(check, steps, used);
  }

  /**
   * One step as it runs: itself, or for a `use` step the used check's steps, each labelled with that check's name.
   *
   * @param step - the step.
   * @param byName - every check by name.
   * @param chain - the checks being expanded, outermost first.
   * @param used - receives every check used.
   * @returns the steps, or why the use cannot be expanded.
   */
  private resolveStep(
    step: ILoadedStep,
    byName: ReadonlyMap<string, ILoadedCheck>,
    chain: readonly string[],
    used: Set<ILoadedCheck>,
  ): ILoadedStep[] | ICheckUseProblem {
    const { if: condition, use: usedName } = step.config;
    if (condition !== undefined) {
      const guard = { blockIndex: step.index, condition };
      return this.resolveBlock(
        step,
        guard,
        (inner) => this.resolveStep(inner, byName, chain, used),
        (usedName) => ({
          chain: [...chain, ...this.traceBlockHolder(usedName, byName)],
          isCycle: false,
          isNestedCondition: true,
        }),
      );
    }
    return usedName === undefined ? [step] : this.resolveUse(step, byName, chain, used);
  }

  /**
   * A `use` step as it runs: the used check's steps, resolved in turn, each labelled with that check's name.
   *
   * @param step - a step whose `use` is set.
   * @param byName - every check by name.
   * @param chain - the checks being expanded, outermost first.
   * @param used - receives every check used.
   * @returns the steps, or why the use cannot be expanded.
   */
  private resolveUse(
    step: ILoadedStep,
    byName: ReadonlyMap<string, ILoadedCheck>,
    chain: readonly string[],
    used: Set<ILoadedCheck>,
  ): ILoadedStep[] | ICheckUseProblem {
    const usedName = step.config.use ?? '';
    const path = [...chain, usedName];
    const target = byName.get(usedName);
    if (chain.includes(usedName) || target === undefined) {
      return { chain: path, isCycle: target !== undefined, isNestedCondition: false };
    }
    used.add(target);
    const steps: ILoadedStep[] = [];
    for (const inner of target.steps) {
      const resolved = this.resolveStep(inner, byName, path, used);
      if (!Array.isArray(resolved)) {
        return resolved;
      }
      steps.push(...resolved.map((each) => ({ ...each, label: `${usedName} / ${each.label}` })));
    }
    return this.withUseVariables(steps, step.config.variables);
  }

  /**
   * A condition block as it runs (M17 design 2 §8.3): the block's own step, which decides the condition, then each
   * inner step resolved (a `use` expanded), every one carrying the block's guard. An inner step's timeout is its own,
   * else the check's, which the block's own step holds.
   *
   * @param block - the block's step.
   * @param guard - its `if`, and its index until the steps are numbered.
   * @param resolveInner - resolves one inner step as {@link resolveStep} does.
   * @param refuseNested - the problem for an inner `use` of the named check, which brings a block in.
   * @returns the steps, or why one cannot be expanded: an inner `use` of a check that holds a block of its own is an
   *   `if` inside an `if`.
   */
  private resolveBlock(
    block: ILoadedStep,
    guard: ILoadedStepGuard,
    resolveInner: (inner: ILoadedStep) => ILoadedStep[] | ICheckUseProblem,
    refuseNested: (usedName: string) => ICheckUseProblem,
  ): ILoadedStep[] | ICheckUseProblem {
    const steps: ILoadedStep[] = [block];
    for (const config of block.config.steps ?? []) {
      const inner: ILoadedStep = {
        config,
        index: block.index,
        label: this.labelOf(config),
        timeoutMs: config.timeoutMs ?? block.timeoutMs,
      };
      const resolved = resolveInner(inner);
      if (!Array.isArray(resolved)) {
        return resolved;
      }
      if (resolved.some((each) => each.config.if !== undefined)) {
        return refuseNested(config.use ?? '');
      }
      steps.push(
        ...resolved.map((each) =>
          each.useVariables === undefined
            ? { ...each, guard }
            : { ...each, guard, useVariablesInBlock: each.useVariables.length },
        ),
      );
    }
    return steps;
  }

  /**
   * The uses from a check to the one that holds a condition block itself, such as `a`, `b` when `a` uses `b` and `b`
   * holds the block; called only for a check whose expansion brought a block in, so one is found, and the uses form
   * no cycle, since they expanded.
   */
  private traceBlockHolder(name: string, byName: ReadonlyMap<string, ILoadedCheck>): string[] {
    const steps = byName.get(name)?.file.steps ?? [];
    if (steps.some((step) => step.if !== undefined)) {
      return [name];
    }
    for (const step of steps) {
      const trace = step.use === undefined ? [] : this.traceBlockHolder(step.use, byName);
      if (trace.length > 0) {
        return [name, ...trace];
      }
    }
    return [];
  }

  /** The used steps with the `use` step's `variables` added to the last one, set once it has passed. */
  private withUseVariables(
    steps: readonly ILoadedStep[],
    variables: Readonly<Record<string, string>> | undefined,
  ): ILoadedStep[] {
    const last = steps.at(-1);
    if (variables === undefined || last === undefined) {
      return [...steps];
    }
    const useVariables = [...(last.useVariables ?? []), variables];
    return [...steps.slice(0, -1), { ...last, useVariables }];
  }

  /**
   * The check with its expanded steps numbered from 1, the environment names of every check it uses added, and the
   * used checks' own `variables` merged under its own, so a used check that reads its `variables` runs as it does
   * alone and the caller's values win (fix round 3, review M3).
   */
  private withExpandedSteps(
    check: ILoadedCheck,
    steps: readonly ILoadedStep[],
    used: ReadonlySet<ILoadedCheck>,
  ): ILoadedCheck {
    const environmentNames = [
      ...check.environmentNames,
      ...[...used].flatMap((usedCheck) => usedCheck.environmentNames),
    ];
    const layers = [
      ...[...used].map((usedCheck) => usedCheck.file.variables),
      check.file.variables,
    ];
    const variables = layers.reduce<Record<string, string>>(
      (merged, layer) => ({ ...merged, ...layer }),
      {},
    );
    return {
      ...check,
      file: Object.keys(variables).length === 0 ? check.file : { ...check.file, variables },
      environmentNames: [...new Set(environmentNames)].sort(),
      steps: this.numberSteps(steps),
    };
  }

  /**
   * Numbers the expanded steps from 1 and points each guard at its block's new number: the nearest block step before
   * it, since a block's steps follow it and hold no block (M17 design 2 §8.3).
   */
  private numberSteps(steps: readonly ILoadedStep[]): ILoadedStep[] {
    let blockIndex = 0;
    return steps.map((step, position) => {
      const index = position + 1;
      if (step.config.if !== undefined) {
        blockIndex = index;
      }
      return step.guard === undefined
        ? { ...step, index }
        : { ...step, index, guard: { ...step.guard, blockIndex } };
    });
  }

  private buildSchedule(file: IMonitorCheckFile): ILoadedSchedule | null {
    if (file.schedule === undefined) {
      return null;
    }
    const { every, cron } = file.schedule;
    return {
      everyMs: every === undefined ? null : this.durationParserService.parse(every),
      cron: cron ?? null,
    };
  }

  private buildStep(
    file: IMonitorCheckFile,
    config: IMonitorStepConfig,
    position: number,
  ): ILoadedStep {
    return {
      config,
      index: position + 1,
      label: this.labelOf(config),
      timeoutMs: config.timeoutMs ?? file.timeoutMs ?? defaultStepTimeoutMs,
    };
  }

  /**
   * The step's name, else `METHOD` and the path (or URL) of a request, else the `call` name, else `use` and the check,
   * else `if` and the condition, else the pause.
   */
  private labelOf(config: IMonitorStepConfig): string {
    if (config.name !== undefined) {
      return config.name;
    }
    if (config.if !== undefined) {
      const { left, is, right } = config.if;
      return ['if', left, is, right === undefined ? '' : JSON.stringify(right)].join(' ').trim();
    }
    return this.labelOfWork(config);
  }

  /**
   * A request's `METHOD` and path (or URL), else `use` and the check, else `unconverted` and the source step type, else
   * the `call` name, else the pause.
   */
  private labelOfWork(config: IMonitorStepConfig): string {
    if (config.request !== undefined) {
      return `${config.request.method} ${config.request.path ?? config.request.url ?? ''}`;
    }
    if (config.use !== undefined) {
      return `use ${config.use}`;
    }
    if (config.unconverted !== undefined) {
      return `unconverted ${config.unconverted.stepType}`;
    }
    return config.call ?? `pause ${config.pause ?? ''}`;
  }
}
