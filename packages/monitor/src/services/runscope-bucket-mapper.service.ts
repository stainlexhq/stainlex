import {
  runscopeSubtestStubPrefix,
  runscopeTriggerUrlPattern,
} from '../constants/runscope-environment-names.constant.js';
import { RunscopeStepType } from '../enums/runscope-step-type.enum.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IImportSite } from '../interfaces/i-import-site.js';
import type { IMappedBucket } from '../interfaces/i-mapped-bucket.js';
import type { IMappedBucketEnvironment } from '../interfaces/i-mapped-bucket-environment.js';
import type { IMappedBucketSchedule } from '../interfaces/i-mapped-bucket-schedule.js';
import type { IMonitorCheckFile } from '../interfaces/i-monitor-check-file.js';
import type { IMonitorChannelConfig } from '../interfaces/i-monitor-channel-config.js';
import type { IRunscopeEnvironment } from '../interfaces/i-runscope-environment.js';
import type { IRunscopeImportSource } from '../interfaces/i-runscope-import-source.js';
import type { IRunscopeSubtestTarget } from '../interfaces/i-runscope-subtest-target.js';
import type { IRunscopeTestExport } from '../interfaces/i-runscope-test-export.js';
import type { IRunscopeUnknownField } from '../interfaces/i-runscope-unknown-field.js';
import type { ImportItemBuilderService } from './import-item-builder.service.js';
import { toSlug, toUniqueSlugs } from './check-name.function.js';
import type { RunscopeEnvironmentMapperService } from './runscope-environment-mapper.service.js';
import type { RunscopeScheduleMapperService } from './runscope-schedule-mapper.service.js';
import type { RunscopeScriptMapperService } from './runscope-script-mapper.service.js';

/** The test name of the findings about environments, which belong to no one test. */
const environmentsTestName = 'environments';

/** The test name of the findings about a schedule read from a file, which belongs to no one test. */
const schedulesTestName = 'schedules';

/**
 * Maps what every check of a Runscope import shares, once per import (F48 task 961, mapping page sections 5, 6 and
 * 8): the environments with their scripts, the schedules, and a finding per key the importer does not read.
 *
 * @remarks
 * Mapping these once, not once per test, keeps their findings and their moved secrets from repeating per check.
 */
export class RunscopeBucketMapperService {
  /**
   * @param itemBuilder - builds the findings of this service.
   * @param environmentMapper - maps each environment (sections 5, 7 and 9).
   * @param scheduleMapper - maps each schedule (section 8).
   * @param scriptMapper - maps each environment's scripts (section 6).
   */
  constructor(
    private readonly itemBuilder: ImportItemBuilderService,
    private readonly environmentMapper: RunscopeEnvironmentMapperService,
    private readonly scheduleMapper: RunscopeScheduleMapperService,
    private readonly scriptMapper: RunscopeScriptMapperService,
  ) {}

  /**
   * Maps the environments and schedules of an import source and reports its unknown keys.
   *
   * @param source - what was read from files or pulled.
   * @returns the environments that can be filed under a name (a later one of a taken name renamed `-2`, `-3`), the
   *   schedules that can be written (each naming its environment as renamed), each test's distinct check name, and
   *   every finding: unknown keys first, then the environments', then the schedules'.
   */
  mapBucket(source: IRunscopeImportSource): IMappedBucket {
    const items = source.unknownFields.map((field) => this.reportUnknownField(field));
    const mappedEnvironments = source.environments.flatMap((environment, index) =>
      this.mapEnvironment(environment, source.environments, index, items),
    );
    const environments = this.renameDuplicateEnvironments(mappedEnvironments, source, items);
    const testNames = toUniqueSlugs(
      source.tests.map((test) => test.name),
      'test',
    );
    const checkNames = new Map(source.tests.map((test, index) => [test, testNames[index] ?? '']));
    const schedules = source.schedules.flatMap((entry, index) => {
      const sourcePath = `/schedules/${index}`;
      const site: IImportSite = {
        testName: this.resolveTestName(entry.test, checkNames),
        stepIndex: null,
        sourcePath,
      };
      const mapped = this.scheduleMapper.mapSchedule(entry.schedule, source.environments, site);
      items.push(...mapped.items);
      if (mapped.value === null) {
        return [];
      }
      const scheduled = environments.find(
        ({ source: environment }) =>
          environment.id !== undefined && environment.id === entry.schedule.environment_id,
      );
      const environment = scheduled?.mapped.name ?? mapped.value.environment;
      return [{ test: entry.test, mapped: { ...mapped.value, environment }, sourcePath }];
    });
    return {
      environments,
      schedules,
      checkNames,
      subtestTargets: this.resolveSubtestTargets(source.tests, checkNames),
      channels: this.mergeChannels(environments, source, items),
      items,
    };
  }

  /**
   * Resolves the test of each subtest step (F48, 2026-12-12): a test of the import whose `id` is the step's
   * `test_uuid`, or whose `trigger_url` holds it, is used by its check name; any other gets a stub named
   * `runscope-test-<uuid>`. The BlazeMeter test-detail spec shows `test_uuid` as the test's `id`, not the trigger
   * uuid, but an export carries no `id`, so both are tried.
   *
   * @param tests - the import's tests.
   * @param checkNames - each test's check name.
   * @returns one target per distinct `test_uuid`, in the order first seen.
   */
  private resolveSubtestTargets(
    tests: readonly IRunscopeTestExport[],
    checkNames: ReadonlyMap<IRunscopeTestExport, string>,
  ): Map<string, IRunscopeSubtestTarget> {
    const byTriggerId = new Map(
      tests.flatMap((test): Array<[string, string]> => {
        const checkName = checkNames.get(test) ?? '';
        const triggerId = runscopeTriggerUrlPattern.exec(test.trigger_url ?? '')?.[1];
        return [test.id, triggerId].flatMap((id) => (id === undefined ? [] : [[id, checkName]]));
      }),
    );
    const targets = new Map<string, IRunscopeSubtestTarget>();
    for (const step of tests.flatMap((test) => test.steps)) {
      const uuid = step.test_uuid;
      if (
        step.step_type === String(RunscopeStepType.subtest) &&
        uuid !== undefined &&
        !targets.has(uuid)
      ) {
        const imported = byTriggerId.get(uuid);
        targets.set(uuid, {
          uuid,
          bucketKey: step.bucket_key ?? '',
          checkName: imported ?? `${runscopeSubtestStubPrefix}${toSlug(uuid)}`,
          isImported: imported !== undefined,
        });
      }
    }
    return targets;
  }

  /**
   * Picks a test's schedule (mapping page section 8): the first that can be written of those that belong to the test,
   * its own or a file's, in source order. A check has one schedule.
   *
   * @param test - the test.
   * @param schedules - the import's schedules that can be written.
   * @returns the schedule, or `null` when the test has none.
   */
  pickSchedule(
    test: IRunscopeTestExport,
    schedules: readonly IMappedBucketSchedule[],
  ): IMappedBucketSchedule | null {
    return schedules.find((schedule) => schedule.test === null || schedule.test === test) ?? null;
  }

  /**
   * Reports each schedule no check took: Runscope runs a test on up to ten schedules (raw 10 section 1.2), a check has
   * one.
   *
   * @param bucket - the import's schedules that can be written and each test's check name.
   * @param used - the schedules a check took.
   * @returns one `manual` finding per schedule left out.
   */
  reportUnusedSchedules(
    bucket: IMappedBucket,
    used: ReadonlySet<IMappedBucketSchedule>,
  ): IImportItem[] {
    return bucket.schedules
      .filter((schedule) => !used.has(schedule))
      .map((schedule) =>
        this.itemBuilder.manual(
          {
            testName: this.resolveTestName(schedule.test, bucket.checkNames),
            stepIndex: null,
            sourcePath: schedule.sourcePath,
          },
          'The schedule is not written: a check takes one schedule, and an earlier one was taken.',
          'Copy the check file with this schedule, or drop the schedule.',
        ),
      );
  }

  /**
   * Reports each alert channel no written check routes to: it is left out of `config.yml` (no dead config).
   *
   * @param channels - the import's channels by name.
   * @param checks - the written checks.
   * @returns one `withChanges` finding per channel left out.
   */
  reportUnusedChannels(
    channels: Readonly<Record<string, IMonitorChannelConfig>>,
    checks: readonly IMonitorCheckFile[],
  ): IImportItem[] {
    const used = new Set(checks.flatMap((check) => check.alerts ?? []));
    return Object.keys(channels)
      .filter((name) => !used.has(name))
      .map((name) =>
        this.itemBuilder.withChanges(
          { testName: environmentsTestName, stepIndex: null, sourcePath: `/channels/${name}` },
          `The alert channel "${name}" is not written: no written check runs in the environment that sets it.`,
        ),
      );
  }

  /**
   * Maps one environment, its initial script apart from its request scripts.
   *
   * @remarks
   * The script mapper reads `script` with the pre-request scripts as one `before`; it is given the environment twice,
   * once with only `script` and once without it, so the initial script can run once and the others per request.
   *
   * @param environment - the environment.
   * @param environments - every environment of the source, where its parent is looked up.
   * @param index - its place in the source.
   * @param items - receives its findings.
   * @returns the mapped environment, or nothing when it has neither a name nor an id.
   */
  private mapEnvironment(
    environment: IRunscopeEnvironment,
    environments: readonly IRunscopeEnvironment[],
    index: number,
    items: IImportItem[],
  ): IMappedBucketEnvironment[] {
    const site: IImportSite = {
      testName: environmentsTestName,
      stepIndex: null,
      sourcePath: `/environments/${index}`,
    };
    const mapped = this.environmentMapper.mapEnvironment(
      environment,
      environments,
      environmentsTestName,
    );
    const initial = this.scriptMapper.mapEnvironmentScripts(
      { initial_variables: {}, script: environment.script },
      site,
    );
    const requestScripts = this.scriptMapper.mapEnvironmentScripts(
      { ...environment, script: undefined },
      site,
    );
    items.push(...mapped.items, ...initial.items, ...requestScripts.items);
    if (mapped.value === null) {
      return [];
    }
    return [
      {
        source: environment,
        mapped: mapped.value,
        initialScript: initial.value?.before ?? null,
        requestScripts: requestScripts.value,
      },
    ];
  }

  /**
   * Gives each environment whose name an earlier one took a distinct name, `-2`, `-3` in source order, so neither is
   * dropped from `environments.yml` (final review B-I2).
   *
   * @param environments - the mapped environments, in source order.
   * @param source - the import source, for each environment's place.
   * @param items - receives one `withChanges` finding per rename.
   * @returns the environments, the duplicates renamed.
   */
  private renameDuplicateEnvironments(
    environments: readonly IMappedBucketEnvironment[],
    source: IRunscopeImportSource,
    items: IImportItem[],
  ): IMappedBucketEnvironment[] {
    const taken = new Set<string>();
    return environments.map((entry) => {
      const { name } = entry.mapped;
      let unique = name;
      for (let suffix = 2; taken.has(unique); suffix += 1) {
        unique = `${name}-${suffix}`;
      }
      taken.add(unique);
      if (unique === name) {
        return entry;
      }
      items.push(
        this.itemBuilder.withChanges(
          {
            testName: environmentsTestName,
            stepIndex: null,
            sourcePath: `/environments/${source.environments.indexOf(entry.source)}/name`,
          },
          `An earlier environment is also named "${name}", so this one is written as "${unique}".`,
          `Check the checks that run in "${unique}"; rename it in environments.yml and those checks if you wish.`,
        ),
      );
      return { ...entry, mapped: { ...entry.mapped, name: unique } };
    });
  }

  /**
   * Collects the alert channels of every environment for `config.yml`. Channels are named from their environment, so
   * two environments of one name (renamed `-2` above) can name one channel twice; the first is kept and a differing
   * second is reported.
   *
   * @param environments - the mapped environments, renamed.
   * @param source - the import source, for each environment's place.
   * @param items - receives one `manual` finding per channel name that two environments define differently.
   * @returns the channels by name.
   */
  private mergeChannels(
    environments: readonly IMappedBucketEnvironment[],
    source: IRunscopeImportSource,
    items: IImportItem[],
  ): Record<string, IMonitorChannelConfig> {
    const channels: Record<string, IMonitorChannelConfig> = {};
    for (const entry of environments) {
      for (const [name, channel] of Object.entries(entry.mapped.channels)) {
        const existing = channels[name];
        if (existing === undefined) {
          channels[name] = channel;
        } else if (JSON.stringify(existing) !== JSON.stringify(channel)) {
          items.push(
            this.itemBuilder.manual(
              {
                testName: environmentsTestName,
                stepIndex: null,
                sourcePath: `/environments/${source.environments.indexOf(entry.source)}`,
              },
              `The alert channel "${name}" is also defined, differently, by an earlier environment of the same name; only the first is written.`,
              'Add the channel of this environment to config.yml under another name, and list it in alerts: of the checks that run in it.',
            ),
          );
        }
      }
    }
    return channels;
  }

  /** The check name findings about a test's schedule are filed under; `schedules` for a file's schedule. */
  private resolveTestName(
    test: IRunscopeTestExport | null,
    checkNames: ReadonlyMap<IRunscopeTestExport, string>,
  ): string {
    return test === null ? schedulesTestName : (checkNames.get(test) ?? toSlug(test.name));
  }

  /**
   * @param field - a key the reader found that the interfaces do not list.
   * @returns the `manual` finding that names it and where it was read.
   */
  private reportUnknownField(field: IRunscopeUnknownField): IImportItem {
    return this.itemBuilder.manual(
      { testName: '', stepIndex: null, sourcePath: field.pointer },
      `The key is not one the importer reads (in ${field.source}), so it was not imported.`,
      'Check whether the test depends on it, and add it to the check file by hand.',
    );
  }
}
