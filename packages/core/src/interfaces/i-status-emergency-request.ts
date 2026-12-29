import type { IDiagnostic } from '@stainlex/diagnostics';

/** Which store a command writes to without the admin (F50, design part 1 §5.4). It says all that is needed. */
export interface IStatusEmergencyRequest {
  /** The public store: `--store`, or `publishTo` of `status.yml`. */
  storeAddress: string;
  /** The absolute folder that a store such as `./page` is in. */
  directory: string;
  /** What the person typed after `stainlex`, for the line that a newer version must be run with. */
  commandArguments: readonly string[];
  /** What to type after `stainlex` to publish what is on record already, with the same store. */
  publishArguments: readonly string[];
  /** Told what a person should know of the store and what does not stop anything. */
  onDiagnostic: (diagnostic: IDiagnostic) => void;
}

/** What `status publish --without-admin` is asked to do (F50, design appendix §C). */
export interface IStatusEmergencyPublishRequest extends IStatusEmergencyRequest {
  /** Where the page is, when it moves to a new store, which `storeAddress` then is; else `null`. */
  movedFrom: IStatusPagePlaces | null;
  /** Whether to leave out the team's own CSS, header and footer, when they hide the news. */
  isPlain: boolean;
  /** Whether to find out only what would be written. */
  isDryRun: boolean;
  /** Whether that is a drill, which leaves its time in the store. */
  isDrill: boolean;
}

/** Where a page is that moves to a new store without the admin. Either place may be down. */
export interface IStatusPagePlaces {
  /** Where readers open it: `publicUrl` of `status.yml`; `null` when that is not set. */
  publicUrl: string | null;
  /** Its old store: `publishTo` of `status.yml`; `null` when that is not set. */
  storeAddress: string | null;
  /** The absolute folder that an old store such as `./page` is in. */
  directory: string;
}
