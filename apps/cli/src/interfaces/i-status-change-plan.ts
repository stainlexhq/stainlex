import type { IEmergencyRequest, ISiteModel } from '@stainlex/status';

/** A change a command makes, worked out from the page as it is (F50, design part 1 §5.4). */
export interface IStatusChangePlan extends IEmergencyRequest {
  /** What was understood of the times that were typed. It is printed before anything is written. */
  readBack: readonly string[];
  /** Whether it records an incident that is over, which only the admin can; not, when left out. */
  isBackfilled?: boolean;
}

/** Works out the change of a command. It refuses a name or a time it cannot read. */
export type StatusChangePlanner = (page: ISiteModel) => IStatusChangePlan;
