import type { IDoctorReport } from '@stainlex/core';

/** What `stainlex status doctor --format json` prints (F50, design appendix §C). */
export interface IStatusDoctorJsonReport extends IDoctorReport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
}
