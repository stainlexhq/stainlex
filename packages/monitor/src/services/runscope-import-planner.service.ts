import { stringify } from 'yaml';

import { settingsFileName } from '../constants/monitor-settings.constant.js';
import { runscopeStubPlaceholderVariable } from '../constants/runscope-environment-names.constant.js';
import type { IImportReportContext } from '../interfaces/i-import-report-context.js';
import type { IMappedBucket } from '../interfaces/i-mapped-bucket.js';
import type { IMappedBucketSchedule } from '../interfaces/i-mapped-bucket-schedule.js';
import type { IMappedTest } from '../interfaces/i-mapped-test.js';
import type { IMonitorChannelConfig } from '../interfaces/i-monitor-channel-config.js';
import type { IMonitorCheckFile } from '../interfaces/i-monitor-check-file.js';
import type { IMonitorEnvironmentsFile } from '../interfaces/i-monitor-environments-file.js';
import type { IPlannedFile } from '../interfaces/i-planned-file.js';
import type { IRunscopeImportPlannerParts } from '../interfaces/i-runscope-import-planner-parts.js';
import type { IRunscopeImportRun } from '../interfaces/i-runscope-import-run.js';
import type { IRunscopeImportScope } from '../interfaces/i-runscope-import-scope.js';
import type { IRunscopeImportSource } from '../interfaces/i-runscope-import-source.js';
import type { IRunscopeSubtestTarget } from '../interfaces/i-runscope-subtest-target.js';
import type { ISecretMoveOutcome } from '../interfaces/i-secret-move-outcome.js';

/** The report's path under `--out` (appendix F.1 step 5). */
const reportPath = 'runscope-import-report.md';

/**
 * Plans a Runscope import from what was read (F48 task 961, appendix F.1 steps 2 to 6): maps, moves secrets, renders
 * the check files, `environments.yml` and the report, and counts the fidelity. It writes nothing.
 *
 * @remarks
 * The environments and schedules are mapped once. Secrets are named over the whole bucket before any file is final:
 * a naming pass moves the environments' secrets, then each check's in test order, and only its complete registry of
 * secret names is kept; the real pass then moves every file again seeded with that registry, so a value first flagged
 * by a later check is moved out of the environments and the earlier checks too (final review B-I1). Each pass threads
 * the moved environments and the secret names, so one value keeps one name bucket-wide and no finding repeats per
 * check. A step left out is written as a marker; every other `manual` finding is marked in one check's `unconverted:`
 * list (M17 design 2 §8.6), and the report lists each marker with its file and line.
 */
export class RunscopeImportPlannerService {
  /**
   * @param parts - the bucket mapper, the check assembler, the report service, the check writer and the marker
   *   service.
   */
  constructor(private readonly parts: IRunscopeImportPlannerParts) {}

  /**
   * Plans the import.
   *
   * @param source - the tests, environments, schedules and unknown keys read.
   * @param scope - the bucket folder, the report's source line and the version.
   * @returns the planned files (checks, `environments.yml`, the report last), every finding, the fidelity and what
   *   the report names beside the findings. No secret value is in any of them.
   */
  plan(source: IRunscopeImportSource, scope: IRunscopeImportScope): IRunscopeImportRun {
    const bucket = this.parts.bucketMapper.mapBucket(source);
    const environments = this.toEnvironmentsFile(bucket);
    const environmentsMove = this.parts.checkAssembler.moveEnvironmentSecrets(
      environments,
      scope.bucketSlug,
      this.nameBucketSecrets(source, bucket, environments, scope.bucketSlug),
    );
    const used = new Set<IMappedBucketSchedule>();
    const mappedTests = this.assembleChecks(source, bucket, environmentsMove, used);
    const moves = [environmentsMove, ...mappedTests.map(({ moved }) => moved)];
    const writtenChecks = mappedTests
      .map(({ moved }) => moved.file)
      .filter((file) => file.steps.length > 0);
    const items = [
      ...bucket.items,
      ...environmentsMove.items,
      ...mappedTests.flatMap(({ items: found, moved }) => [...found, ...moved.items]),
      ...this.parts.bucketMapper.reportUnusedSchedules(bucket, used),
      ...this.parts.bucketMapper.reportUnusedChannels(bucket.channels, writtenChecks),
    ];
    const subtestStubs = this.listSubtestStubs(bucket);
    const fidelity = this.parts.reportService.countFidelity(items);
    const checks = this.parts.markers.markChecks(writtenChecks, items, bucket, source.environments);
    const channelFile = this.renderChannels(bucket.channels, checks, scope);
    const renderedFiles = [
      ...this.renderFiles(
        scope.bucketSlug,
        checks,
        moves.at(-1)?.environments ?? environmentsMove.environments,
      ),
      ...subtestStubs.map((target) => this.renderStub(scope.bucketSlug, target)),
      ...(channelFile.file === null ? [] : [channelFile.file]),
    ];
    const context: IImportReportContext = {
      source: scope.source,
      version: scope.version,
      movedSecrets: moves.flatMap((moved) => moved.movedSecrets),
      keptValues: moves.flatMap((moved) => moved.keptValues),
      subtestStubs,
      channelBlock: channelFile.block,
      markers: this.parts.markers.locateMarkers(renderedFiles),
    };
    return {
      plannedFiles: [
        ...renderedFiles,
        {
          path: reportPath,
          text: this.parts.reportService.toMarkdown(items, fidelity, context),
          check: null,
        },
      ],
      items,
      fidelity,
      context,
    };
  }

  /** @returns the `environments.yml` document of the mapped environments. */
  private toEnvironmentsFile(bucket: IMappedBucket): IMonitorEnvironmentsFile {
    return {
      environments: Object.fromEntries(
        bucket.environments.map(({ mapped }) => [mapped.name, mapped.environment]),
      ),
    };
  }

  /** @returns the subtest targets the import does not hold, each written as a stub check. */
  private listSubtestStubs(bucket: IMappedBucket): IRunscopeSubtestTarget[] {
    return [...bucket.subtestTargets.values()].filter(({ isImported }) => !isImported);
  }

  /**
   * The naming pass: moves the environments' and every check's secrets once and keeps only the registry it ends with.
   *
   * @param source - the tests.
   * @param bucket - the mapped environments and schedules.
   * @param environments - the mapped environments file.
   * @param bucketSlug - names the empty check the environments are moved beside.
   * @returns every secret value of the bucket with its environment variable name; never written.
   */
  private nameBucketSecrets(
    source: IRunscopeImportSource,
    bucket: IMappedBucket,
    environments: IMonitorEnvironmentsFile,
    bucketSlug: string,
  ): ReadonlyMap<string, string> {
    const first = this.parts.checkAssembler.moveEnvironmentSecrets(
      environments,
      bucketSlug,
      new Map(),
    );
    const mappedTests = this.assembleChecks(source, bucket, first, new Set());
    return mappedTests.at(-1)?.moved.secretNames ?? first.secretNames;
  }

  /**
   * Builds each test's check in order, threading each move's outcome into the next.
   *
   * @param source - the tests.
   * @param bucket - the mapped environments and schedules.
   * @param first - the environments' move, which the first check continues from.
   * @param used - receives each schedule a check takes.
   * @returns one mapped test per test, in order.
   */
  private assembleChecks(
    source: IRunscopeImportSource,
    bucket: IMappedBucket,
    first: ISecretMoveOutcome,
    used: Set<IMappedBucketSchedule>,
  ): IMappedTest[] {
    const mappedTests: IMappedTest[] = [];
    let previous = first;
    for (const test of source.tests) {
      const schedule = this.parts.bucketMapper.pickSchedule(test, bucket.schedules);
      if (schedule !== null) {
        used.add(schedule);
      }
      const mappedTest = this.parts.checkAssembler.assembleCheck(test, schedule, bucket, previous);
      previous = mappedTest.moved;
      mappedTests.push(mappedTest);
    }
    return mappedTests;
  }

  /**
   * The stub check of a subtest target not in the import (F48, 2026-12-12): one request step that reads a variable
   * nothing sets (`runscopeStubPlaceholderVariable`), so a check that uses it loads but fails, before anything is
   * sent, at a step labelled `<stub> is a placeholder: import that test` (fix round 3, review M4). Its header comment
   * and description name the test to import in its place.
   *
   * @param bucketSlug - names the bucket in the header comment.
   * @param target - the subtest target.
   * @returns the planned `<runscope-test-uuid>.monitor.yml`.
   */
  private renderStub(bucketSlug: string, target: IRunscopeSubtestTarget): IPlannedFile {
    const { uuid, bucketKey, checkName } = target;
    const check: IMonitorCheckFile = {
      name: checkName,
      description: `Stub for Runscope test ${uuid} in bucket ${bucketKey}, which this import could not match to a test.`,
      steps: [
        {
          name: `${checkName} is a placeholder: import that test`,
          note: `Replace this file with the check of Runscope test ${uuid}.`,
          request: { method: 'GET', url: `{{${runscopeStubPlaceholderVariable}}}` },
        },
      ],
    };
    const header = [
      `Imported from Runscope bucket ${bucketSlug}`,
      `Stub: import Runscope test ${uuid} from bucket ${bucketKey}, then point each "use: ${checkName}" at the`,
      `imported check's name, or replace this file with the imported check and set its name: to ${checkName}.`,
    ].join('\n');
    return {
      path: `${checkName}.monitor.yml`,
      text: this.parts.checkWriter.toYaml(check, header),
      check,
    };
  }

  /**
   * The alert channels of the import (M17 task 1244, appendix §F): `config.yml` when it does not exist, else the block
   * the report prints under "Add to config.yml". A file is never overwritten.
   *
   * @param channels - the bucket's channels by name; only `{{env.NAME}}` references.
   * @param checks - the written checks; a channel none of them lists in `alerts:` is left out.
   * @param scope - names the bucket and tells whether `config.yml` exists.
   * @returns the planned `config.yml`, or the block to print, or neither when there is no channel.
   */
  private renderChannels(
    allChannels: Record<string, IMonitorChannelConfig>,
    checks: readonly IMonitorCheckFile[],
    scope: IRunscopeImportScope,
  ): { file: IPlannedFile | null; block: string | null } {
    const used = new Set(checks.flatMap((check) => check.alerts ?? []));
    const channels = Object.fromEntries(
      Object.entries(allChannels).filter(([name]) => used.has(name)),
    );
    if (Object.keys(channels).length === 0) {
      return { file: null, block: null };
    }
    const yaml = stringify({ channels }, { lineWidth: 0 });
    if (scope.isSettingsFilePresent) {
      return { file: null, block: yaml };
    }
    return {
      file: {
        path: settingsFileName,
        text: `# Imported from Runscope bucket ${scope.bucketSlug}
${yaml}`,
        check: null,
      },
      block: null,
    };
  }

  /**
   * @param bucketSlug - names the bucket in each file's header comment.
   * @param checks - the check files with steps.
   * @param environments - the moved environments file.
   * @returns the check files and `environments.yml`, each with the import header comment.
   */
  private renderFiles(
    bucketSlug: string,
    checks: readonly IMonitorCheckFile[],
    environments: IMonitorEnvironmentsFile,
  ): IPlannedFile[] {
    const header = `Imported from Runscope bucket ${bucketSlug}`;
    return [
      ...checks.map((check) => ({
        path: `${check.name}.monitor.yml`,
        text: this.parts.checkWriter.toYaml(check, header),
        check,
      })),
      {
        path: 'environments.yml',
        text: `# ${header}\n${stringify(environments, { lineWidth: 0 })}`,
        check: null,
      },
    ];
  }
}
