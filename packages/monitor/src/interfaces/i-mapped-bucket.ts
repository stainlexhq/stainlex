import type { IImportItem } from './i-import-item.js';
import type { IMappedBucketEnvironment } from './i-mapped-bucket-environment.js';
import type { IMappedBucketSchedule } from './i-mapped-bucket-schedule.js';
import type { IMonitorChannelConfig } from './i-monitor-channel-config.js';
import type { IRunscopeSubtestTarget } from './i-runscope-subtest-target.js';
import type { IRunscopeTestExport } from './i-runscope-test-export.js';

/**
 * What every check of a Runscope import shares, mapped once (F48 task 961): the environments, the schedules, each
 * test's check name, and the findings about them and about the keys the importer does not read.
 */
export interface IMappedBucket {
  /** The environments that could be filed under a name, in source order. */
  environments: IMappedBucketEnvironment[];
  /** The schedules that can be written, in source order. */
  schedules: IMappedBucketSchedule[];
  /**
   * Each test's check name, distinct bucket-wide: its slug, `-2`, `-3` in test order on a collision, `test-<n>` when
   * the slug is empty (final review B-I3).
   */
  checkNames: ReadonlyMap<IRunscopeTestExport, string>;
  /** Each subtest's target test by its `test_uuid`: an imported test's check, or a stub (F48, 2026-12-12). */
  subtestTargets: ReadonlyMap<string, IRunscopeSubtestTarget>;
  /** The alert channels of every environment, by name, for `config.yml` (M17 task 1244). */
  channels: Record<string, IMonitorChannelConfig>;
  /** The findings of the environments, the schedules and the unknown keys. */
  items: IImportItem[];
}
