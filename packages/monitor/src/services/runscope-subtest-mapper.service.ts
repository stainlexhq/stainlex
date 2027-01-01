import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IImportSite } from '../interfaces/i-import-site.js';
import type { IMappedValue } from '../interfaces/i-mapped-value.js';
import type { IMonitorStepConfig } from '../interfaces/i-monitor-step-config.js';
import type { IRunscopeAssertion } from '../interfaces/i-runscope-assertion.js';
import type { IRunscopeStep } from '../interfaces/i-runscope-step.js';
import type { IRunscopeSubtestTarget } from '../interfaces/i-runscope-subtest-target.js';
import type { IRunscopeVariable } from '../interfaces/i-runscope-variable.js';
import type { ImportItemBuilderService } from './import-item-builder.service.js';

/** A subtest variable read from the run's result: group 1 is the variable the used test set. */
const resultVariablePattern = /^variables\.(.+)$/;

/** What to do with a part of a subtest a `use` step cannot carry. */
const moveToUsedCheckAction = 'Add it to the used check, or to a step after the use, by hand.';

/**
 * Maps a Runscope subtest step to a `use` step (F48, 2026-12-12; the maintainer's ruling): the used test's steps run
 * inline, in the caller's environment and variables, and what they extract is visible after.
 *
 * @remarks
 * A subtest's result is a JSON document whose `result` is `pass` and whose `variables` are those the test set. So
 * `result equal pass` is what a `use` step does by failing when a used step fails, a variable read from
 * `variables.<name>` is visible as `{{<name>}}`, and one read under another name is set by the `use` step's
 * `variables`. Another assertion is dropped with changes; anything else a `use` step cannot carry (another
 * environment, `params`, scripts, another variable shape) would stop the check running unedited, so it is `manual`.
 */
export class RunscopeSubtestMapperService {
  /** @param itemBuilder - builds the items. */
  constructor(private readonly itemBuilder: ImportItemBuilderService) {}

  /**
   * Maps one subtest step.
   *
   * @param step - the Runscope step, `step_type: subtest`.
   * @param site - the step's site.
   * @param targets - each subtest's target by `test_uuid` (`IMappedBucket.subtestTargets`).
   * @returns `use: <check>` with the step's note, or `null` when the step names no test, with every finding.
   */
  mapSubtest(
    step: IRunscopeStep,
    site: IImportSite,
    targets: ReadonlyMap<string, IRunscopeSubtestTarget>,
  ): IMappedValue<IMonitorStepConfig> {
    const target = targets.get(step.test_uuid ?? '');
    if (target === undefined) {
      const reason = 'The subtest names no test (no test_uuid).';
      const action = 'Add a use step naming the check it should run, by hand.';
      const at = this.itemBuilder.child(site, 'test_uuid');
      return { value: null, items: [this.itemBuilder.manual(at, reason, action)] };
    }
    const items = [
      this.reportTarget(target, this.itemBuilder.child(site, 'test_uuid')),
      ...this.reportEnvironment(step, site),
      ...(step.assertions ?? []).map((assertion, index) =>
        this.reportAssertion(assertion, this.itemBuilder.child(site, 'assertions', index)),
      ),
      ...(step.variables ?? []).map((variable, index) =>
        this.reportVariable(variable, this.itemBuilder.child(site, 'variables', index)),
      ),
      ...this.reportCarriedNothing(step, site),
    ];
    return { value: this.toUseStep(step, target), items };
  }

  /** `use: <check>`, with the renamed variables as its `variables` and the step's note. */
  private toUseStep(step: IRunscopeStep, target: IRunscopeSubtestTarget): IMonitorStepConfig {
    const aliases = this.mapAliases(step.variables ?? []);
    const note = step.note === undefined || step.note === '' ? {} : { note: step.note };
    const variables = Object.keys(aliases).length === 0 ? {} : { variables: aliases };
    return { use: target.checkName, ...variables, ...note };
  }

  /**
   * The `use` step's `variables`: each subtest variable read from `variables.<x>` under another name `<y>` becomes
   * `<y>: "{{<x>}}"`, so the steps after read it as Runscope's did, with no edit.
   */
  private mapAliases(variables: readonly IRunscopeVariable[]): Record<string, string> {
    return Object.fromEntries(
      variables.flatMap((variable): Array<[string, string]> => {
        const setName = this.toResultVariableName(variable);
        const { name } = variable;
        return setName === undefined || name === null || name === '' || name === setName
          ? []
          : [[name, `{{${setName}}}`]];
      }),
    );
  }

  private reportTarget(target: IRunscopeSubtestTarget, at: IImportSite): IImportItem {
    const reason = `The subtest becomes use: ${target.checkName}; the test's steps run inline in this check, not as a separate Runscope run.`;
    if (target.isImported) {
      return this.itemBuilder.withChanges(at, reason);
    }
    return this.itemBuilder.manual(
      at,
      `${reason} Runscope test ${target.uuid} (bucket ${target.bucketKey}) is not matched to a test of this import, so ${target.checkName} is a stub and the check cannot run until that test is in place.`,
      `Import Runscope test ${target.uuid} (bucket ${target.bucketKey}), then point this use: at the imported check's name, or replace the stub file with the imported check and set its name: to ${target.checkName}. Importing it in the same run or exporting the whole bucket may link it automatically.`,
    );
  }

  /**
   * Another environment than the caller's, which only `use_parent_environment: false` asks for (manual). With `true`,
   * the subtest runs in the caller's environment and `environment_uuid` is not used: that reading of the field's
   * name is UNCONFIRMED (fix round 4), so a non-empty `environment_uuid` under `true` is listed, `exact`, with the
   * value found (fix round 5), and an empty one is silent. A `use` step always runs in the caller's environment.
   */
  private reportEnvironment(step: IRunscopeStep, site: IImportSite): IImportItem[] {
    const environment = step.environment_uuid ?? '';
    if (step.use_parent_environment !== false) {
      return environment === '' ? [] : [this.reportIgnoredEnvironment(environment, site)];
    }
    const named =
      environment === '' ? 'an environment the export does not name' : `environment ${environment}`;
    return [
      this.itemBuilder.manual(
        this.itemBuilder.child(site, 'use_parent_environment'),
        `Runscope ran this subtest in its own ${named} (use_parent_environment: false); a use step runs in this check's environment, so the used steps may lack that environment's variables.`,
        'Set the variables the used check needs before the use step, or give this check that environment.',
      ),
    ];
  }

  /** The `environment_uuid` a subtest with `use_parent_environment: true` names, read as not used (UNCONFIRMED). */
  private reportIgnoredEnvironment(environment: string, site: IImportSite): IImportItem {
    return this.itemBuilder.exact(
      this.itemBuilder.child(site, 'environment_uuid'),
      `The subtest names environment ${environment} with use_parent_environment: true; it is read as not used, so the use step runs in this check's environment. stainlex could not check that reading against Runscope.`,
      "Check in Runscope that this subtest runs in the calling test's environment.",
    );
  }

  private reportAssertion(assertion: IRunscopeAssertion, at: IImportSite): IImportItem {
    const isResultPass =
      assertion.source === 'response_json' &&
      assertion.property === 'result' &&
      assertion.comparison === 'equal' &&
      assertion.value === 'pass';
    if (isResultPass) {
      return this.itemBuilder.exact(
        at,
        'result equal pass is kept: a use step fails when any of its steps fails.',
      );
    }
    return this.itemBuilder.withChanges(
      at,
      `The subtest assertion ${assertion.source} ${assertion.comparison} is not carried by a use step.`,
      moveToUsedCheckAction,
    );
  }

  private reportVariable(variable: IRunscopeVariable, at: IImportSite): IImportItem {
    const setName = this.toResultVariableName(variable);
    if (setName === undefined || variable.name === null || variable.name === '') {
      return this.itemBuilder.manual(
        at,
        `The subtest variable from ${variable.source} ${variable.property ?? ''} is not one the used test set, so a use step cannot carry it.`,
        moveToUsedCheckAction,
      );
    }
    if (setName === variable.name) {
      return this.itemBuilder.exact(
        at,
        `The used check's {{${setName}}} is visible after the use.`,
      );
    }
    return this.itemBuilder.withChanges(
      at,
      `The used check sets {{${setName}}}; the use step's variables set ${variable.name}: "{{${setName}}}", so the steps after read {{${variable.name}}} as before.`,
    );
  }

  /** The variable the used test set that a subtest variable reads (`variables.<name>` of the result), if any. */
  private toResultVariableName(variable: IRunscopeVariable): string | undefined {
    return variable.source === 'response_json'
      ? resultVariablePattern.exec(variable.property ?? '')?.[1]
      : undefined;
  }

  /** `params`, scripts and `skipped`, which a `use` step does not carry. */
  private reportCarriedNothing(step: IRunscopeStep, site: IImportSite): IImportItem[] {
    const items: IImportItem[] = [];
    if ((step.params ?? []).length > 0) {
      items.push(
        this.itemBuilder.manual(
          this.itemBuilder.child(site, 'params'),
          'The subtest params are not passed: a use step takes none, so the used steps may lack them.',
          'Set them as variables before the use step.',
        ),
      );
    }
    if ((step.scripts ?? []).length > 0 || (step.before_scripts ?? []).length > 0) {
      items.push(
        this.itemBuilder.manual(
          this.itemBuilder.child(site, 'scripts'),
          'The subtest scripts are not run: a use step runs no script, so what they did is lost.',
          moveToUsedCheckAction,
        ),
      );
    }
    if (step.skipped === true) {
      items.push(
        this.itemBuilder.manual(
          this.itemBuilder.child(site, 'skipped'),
          'stainlex could not check what skipped means in Runscope; the use step is written and will run.',
          'Delete the step if Runscope did not run it.',
        ),
      );
    }
    return items;
  }
}
