import type { IStatusExport } from '@stainlex/core';

/** What `stainlex status export` prints, whatever `--format` says (F50, design appendix §C). */
export interface IStatusExportJsonReport extends IStatusExport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
}
