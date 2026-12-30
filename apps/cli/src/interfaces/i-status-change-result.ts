import type { DomainException } from '@stainlex/diagnostics';
import type {
  EmergencyFile,
  IDrillRecord,
  IEmergencyPublication,
  ISiteModel,
} from '@stainlex/status';

/** What came of a command that changes the page, whether it wrote or not (F50, design part 1 §5.4). */
export interface IStatusChangeResult {
  /** The change as it is on record, or would be. */
  file: EmergencyFile;
  /** Where readers see it. */
  publicAddress: string;
  /** The page as it is now, or would be; `null` when it was not published. */
  page: ISiteModel | null;
  /** How it was published; `null` when it was not. */
  publication: IEmergencyPublication | null;
  /** Why it was not, after it was on record. */
  failure: DomainException | null;
  /** The changes on record that are not on the page. */
  waitingFileIds: readonly string[];
  /** The files that would be written; `null` when they were. */
  plannedKeys: readonly string[] | null;
  /** What a drill left in the store; `null` when it was none. */
  drill: IDrillRecord | null;
}
