import type { IFoundSubscriber, ISubscriberListExport } from '@stainlex/core';

/** What `stainlex status subscribers export --format json` prints (F50, design appendix §C). */
export interface IStatusSubscribersExportJsonReport extends ISubscriberListExport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
}

/** What `stainlex status subscribers delete --format json` prints. It has no address: such an output is often kept in a log. */
export interface IStatusSubscribersDeleteJsonReport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** Whether they were deleted; not with `--dry-run`. */
  isRecorded: boolean;
  /** Who they were. */
  subscribers: ReadonlyArray<Pick<IFoundSubscriber, 'channel' | 'id' | 'state'>>;
}
