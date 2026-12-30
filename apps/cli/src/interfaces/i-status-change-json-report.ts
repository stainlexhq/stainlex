import type { IDiagnostic } from '@stainlex/diagnostics';
import type {
  EmergencyFile,
  IDrillRecord,
  ISiteComponent,
  ISiteEvent,
  OverallStatus,
  PublishResult,
} from '@stainlex/status';

/** The `--format json` document of a command that changes the status page (F50, design appendix §C). */
export interface IStatusChangeJsonReport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** The store that was written to; `null` when the admin made the change. */
  storeAddress: string | null;
  /** The admin that made the change; `null` for one without the admin. */
  adminAddress: string | null;
  /** Whether the change is on record. With `--dry-run` and `--drill` it is not. */
  isRecorded: boolean;
  /** Whether readers see it. Always `false` with the admin, which publishes a moment later. */
  isPublished: boolean;
  /** How it was published; `null` when it was not. */
  result: PublishResult | null;
  /** Where readers see it. */
  publicAddress: string;
  /** The change as it is on record, or would be. */
  change: EmergencyFile;
  /** What was understood of the times that were typed. */
  readBack: readonly string[];
  /** The incident or the downtime on the page; `null` for a component, or when nothing was published. */
  event: ISiteEvent | null;
  /** The components the change is about, on the page. */
  components: readonly ISiteComponent[];
  /** The status of the whole page; `null` when nothing was published. */
  overallStatus: OverallStatus | null;
  /** What a person should know: what is not certain, and what happens when the admin is back. */
  notes: readonly string[];
  /** The files that would be written; `null` when they were, and empty with the admin, which writes them itself. */
  plannedKeys: readonly string[] | null;
  /** What `--drill` left in the store; `null` without it. */
  drill: IDrillRecord | null;
  /** The changes on record that are not on the page. */
  waitingFileIds: readonly string[];
  /** Why the page does not show the change; `null` when it does. */
  error: string | null;
  /** The findings. */
  diagnostics: readonly IDiagnostic[];
}
