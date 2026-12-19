import { RunscopeStepType } from '../enums/runscope-step-type.enum.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IImportSite } from '../interfaces/i-import-site.js';
import type { IMappedBucket } from '../interfaces/i-mapped-bucket.js';
import type { IMappedBucketEnvironment } from '../interfaces/i-mapped-bucket-environment.js';
import type { IMappedBucketSchedule } from '../interfaces/i-mapped-bucket-schedule.js';
import type { IMappedTest } from '../interfaces/i-mapped-test.js';
import type { IMonitorCheckFile } from '../interfaces/i-monitor-check-file.js';
import type { IMonitorEnvironmentsFile } from '../interfaces/i-monitor-environments-file.js';
import type { IMonitorStepConfig } from '../interfaces/i-monitor-step-config.js';
import type { IMonitorStepScriptsConfig } from '../interfaces/i-monitor-step-scripts-config.js';
import type { IRunscopeStepMappingContext } from '../interfaces/i-runscope-step-mapping-context.js';
import type { IRunscopeTestExport } from '../interfaces/i-runscope-test-export.js';
import type { ISecretMoveOutcome } from '../interfaces/i-secret-move-outcome.js';
import type { ImportItemBuilderService } from './import-item-builder.service.js';
import type { ImportSecretService } from './import-secret.service.js';
import type { RunscopeScriptMapperService } from './runscope-script-mapper.service.js';
import type { RunscopeStepMapperService } from './runscope-step-mapper.service.js';
import { toSlug } from './check-name.function.js';
import { toStepMarkers } from './runscope-marker.function.js';

/**
 * @param sources - script sources in the order they run; `null` and empty ones are skipped.
 * @returns one source: a lone script verbatim, several each in a block so a `let` or `const` in one cannot collide
 *   with another's, as the script mapper joins them; `null` when there is none.
 */
function joinScripts(sources: ReadonlyArray<string | null | undefined>): string | null {
  const scripts = sources.filter(
    (source): source is string => source !== null && source !== undefined && source !== '',
  );
  if (scripts.length <= 1) {
    return scripts[0] ?? null;
  }
  return scripts.map((script) => ['{', script, '}'].join('\n')).join('\n');
}

/**
 * Builds one check file per Runscope test from its steps and the bucket's mapped environment and schedule, then
 * moves its secrets (F48 task 961, mapping page sections 1, 5, 6 and 8, design §11).
 *
 * @remarks
 * Where Runscope's scripts run (raw 11 section 2): an initial script once before the first step, pre-request and
 * post-response scripts around request steps only, each level in the order shared environment, test environment,
 * step. So the environment's initial scripts open the first request step's `before`, and its request scripts come
 * before the step's own in both `before` and `after`; a pause step gets only its own.
 */
export class RunscopeCheckAssemblerService {
  /**
   * @param stepMapper - maps each step (section 1).
   * @param scriptMapper - maps each step's scripts (section 6).
   * @param importSecret - moves the secrets of each check and of the environments (design §11).
   * @param itemBuilder - builds the finding that names a renamed test.
   */
  constructor(
    private readonly stepMapper: RunscopeStepMapperService,
    private readonly scriptMapper: RunscopeScriptMapperService,
    private readonly importSecret: ImportSecretService,
    private readonly itemBuilder: ImportItemBuilderService,
  ) {}

  /**
   * Moves the secrets of the environments file once, before any check, so its findings do not repeat per check.
   *
   * @param environments - the mapped environments file.
   * @param bucketSlug - names the empty check the secret service is given beside it.
   * @param secretNames - the secret values already named bucket-wide (empty on the naming pass), so a value a check
   *   flags is moved out of the environments too.
   * @returns the moved files and the secret names to thread into the first check.
   */
  moveEnvironmentSecrets(
    environments: IMonitorEnvironmentsFile,
    bucketSlug: string,
    secretNames: ReadonlyMap<string, string>,
  ): ISecretMoveOutcome {
    return this.importSecret.moveSecrets(
      { name: bucketSlug, steps: [] },
      environments,
      secretNames,
    );
  }

  /**
   * Builds one test's check file and moves its secrets.
   *
   * @param test - the Runscope test.
   * @param schedule - its schedule, or `null`; the environment the schedule names is the check's.
   * @param bucket - the bucket's mapped environments and each test's distinct check name.
   * @param previous - the previous move's outcome: its moved environments and its secret names, so one value keeps one
   *   name across the bucket and an environment's secrets are not moved twice.
   * @returns the step findings and the moved files. Every finding of the check, its secret moves included, is filed
   *   under the check's name (the test name as a slug, made distinct bucket-wide), so `countFidelity` counts the test
   *   once; a test whose name is not that check name gets an `exact` finding at `/name` that names it, so the report
   *   still shows the Runscope name.
   */
  assembleCheck(
    test: IRunscopeTestExport,
    schedule: IMappedBucketSchedule | null,
    bucket: IMappedBucket,
    previous: ISecretMoveOutcome,
  ): IMappedTest {
    const { environments } = bucket;
    const environment = this.pickEnvironment(schedule, environments);
    const levels = this.resolveLevels(environment, environments);
    const name = bucket.checkNames.get(test) ?? toSlug(test.name);
    const items: IImportItem[] =
      name === test.name
        ? []
        : [
            this.itemBuilder.exact(
              { testName: name, stepIndex: null, sourcePath: '/name' },
              `The Runscope test "${test.name}" becomes the check ${name}.`,
            ),
          ];
    const file: IMonitorCheckFile = {
      name,
      ...(typeof test.description === 'string' && { description: test.description }),
      ...(environment !== undefined && {
        environment: environment.mapped.name,
        ...environment.mapped.checkSettings,
      }),
      ...(schedule !== null && { schedule: schedule.mapped.schedule }),
      steps: this.mapSteps(test, name, { levels, subtestTargets: bucket.subtestTargets }, items),
    };
    const moved = this.importSecret.moveSecrets(file, previous.environments, previous.secretNames);
    return { items, moved };
  }

  /**
   * The environment a check runs in (mapping page sections 5 and 8): the one its schedule names, else the first that
   * no other names as its parent, which is a test environment with its shared one merged under it, else the first.
   */
  private pickEnvironment(
    schedule: IMappedBucketSchedule | null,
    environments: readonly IMappedBucketEnvironment[],
  ): IMappedBucketEnvironment | undefined {
    const scheduled = schedule?.mapped.environment ?? null;
    const parentIds = new Set(
      environments.flatMap((entry) => entry.source.parent_environment_id ?? []),
    );
    return (
      environments.find((entry) => entry.mapped.name === scheduled) ??
      environments.find(
        (entry) => entry.source.id === undefined || !parentIds.has(entry.source.id),
      ) ??
      environments[0]
    );
  }

  /** The environments whose scripts the check runs, in Runscope's order: the shared parent first, then its own. */
  private resolveLevels(
    environment: IMappedBucketEnvironment | undefined,
    environments: readonly IMappedBucketEnvironment[],
  ): IMappedBucketEnvironment[] {
    if (environment === undefined) {
      return [];
    }
    const parentId = environment.source.parent_environment_id;
    const parent = environments.find(
      (entry) => parentId !== undefined && entry.source.id === parentId,
    );
    return parent === undefined ? [environment] : [parent, environment];
  }

  /**
   * Maps the steps in order, filing their findings under the check's name; an unwritable step is replaced by one marker
   * step per `manual` finding, where it was (M17 design 2 §8.6). A subtest's scripts are reported by the subtest
   * mapper, so none is attached to its `use` step.
   */
  private mapSteps(
    test: IRunscopeTestExport,
    checkName: string,
    { levels, subtestTargets }: IRunscopeStepMappingContext,
    items: IImportItem[],
  ): IMonitorStepConfig[] {
    const steps: IMonitorStepConfig[] = [];
    let initialScripts = levels.map((level) => level.initialScript);
    test.steps.forEach((step, stepIndex) => {
      const site: IImportSite = {
        testName: checkName,
        stepIndex,
        sourcePath: `/steps/${stepIndex}`,
      };
      const mapped = this.stepMapper.mapStep(step, site, subtestTargets);
      const own =
        step.step_type === String(RunscopeStepType.subtest)
          ? { value: null, items: [] }
          : this.scriptMapper.mapStepScripts(step, site);
      items.push(...mapped.items, ...own.items);
      if (mapped.value === null) {
        steps.push(...toStepMarkers(step, [...mapped.items, ...own.items]));
        return;
      }
      const isRequest = mapped.value.request !== undefined;
      const scripts = isRequest
        ? this.combineScripts(initialScripts, levels, own.value)
        : own.value;
      if (isRequest) {
        initialScripts = [];
      }
      steps.push(scripts === null ? mapped.value : { ...mapped.value, scripts });
    });
    return steps;
  }

  /** A request step's scripts: the initial scripts, then each level's request scripts, then its own. */
  private combineScripts(
    initialScripts: ReadonlyArray<string | null>,
    levels: readonly IMappedBucketEnvironment[],
    own: IMonitorStepScriptsConfig | null,
  ): IMonitorStepScriptsConfig | null {
    const before = joinScripts([
      ...initialScripts,
      ...levels.map((level) => level.requestScripts?.before),
      own?.before,
    ]);
    const after = joinScripts([...levels.map((level) => level.requestScripts?.after), own?.after]);
    const scripts: IMonitorStepScriptsConfig = {
      ...(before !== null && { before }),
      ...(after !== null && { after }),
    };
    return Object.keys(scripts).length === 0 ? null : scripts;
  }
}
