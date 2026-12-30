import type { IStorePublishOutcome } from '@stainlex/status';

/** The `--format json` document of `stainlex status preview` (F50, design appendix §C). */
export interface IStatusPreviewJsonReport extends Pick<
  IStorePublishOutcome,
  'serial' | 'missingKeys' | 'diagnostics'
> {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** The absolute folder the page was written to. */
  folder: string;
}
