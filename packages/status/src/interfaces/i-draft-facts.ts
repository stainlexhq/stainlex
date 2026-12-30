import type { ComponentStatus } from '../enums/component-status.enum.js';
import type { IClaimedStatus } from './i-claimed-status.js';
import type { IIncident } from './i-incident.js';
import type { ISignal } from './i-signal.js';

/** A component that checks watch, with all that decides whether its failure needs a draft (F50, design part 2 §6.4). */
export interface IDraftComponent extends ISignal {
  /** The component. */
  componentId: string;
  /** Its public name. */
  name: string;
  /** How bad its checks say it is now; `null` when none of them fails or can say so. */
  status: ComponentStatus | null;
  /** Whether a person waved this failure away, and it is not over yet. */
  isDismissed: boolean;
  /** Whether somebody has switched it to automatic. */
  isAutomatic: boolean;
  /** Whether subscribers are told of its incidents that are published by themselves. */
  isAutomaticTold: boolean;
  /** How many of its incidents were published by themselves today, in the page's zone. */
  automaticToday: number;
  /** The incident the signal belongs to; `null` for none. */
  incidentId: string | null;
  /** When that incident was resolved; `null` while it is not. */
  lastResolvedAt: number | null;
}

/** An incident that is open, or one that was withdrawn, or resolved by itself, a short while ago. */
export interface IDraftIncident extends Pick<
  IIncident,
  'id' | 'state' | 'isAutomatic' | 'startedAt' | 'resolvedAt'
> {
  /** What it says of its components. */
  components: readonly IClaimedStatus[];
  /** The time of its last update. */
  lastUpdateAt: number;
  /** Whether it was withdrawn before and came back. */
  isReturned: boolean;
  /** Whether it is a draft only because changes made without the admin were not taken in when it was made. */
  isWaitingForCatchUp: boolean;
  /** Whether its last public update was to be told to subscribers; `false` for a draft. */
  isTellingWanted: boolean;
}

/** Planned downtime of one component, from when to when it explains a failure. */
export interface IDowntimeCover {
  /** The component. */
  componentId: string;
  /** When it began, or was to begin. */
  startedAt: number;
  /** When it ended, or is to end; `null` when nobody knows: somebody started it after its planned end. */
  endsAt: number | null;
}

/** All that the rule about drafts goes by at one moment (F50, design part 2 §6.4). */
export interface IDraftFacts {
  /** Now, in milliseconds since 1970. */
  nowMs: number;
  /** The page's time zone. */
  timeZone: string;
  /** Whether all that was written without the admin is taken in, so that something may happen by itself. */
  isCaughtUp: boolean;
  /** The components that checks watch, in the page's order. */
  components: readonly IDraftComponent[];
  /** The incidents, the one that began first first. */
  incidents: readonly IDraftIncident[];
  /** The downtime that has begun and that can still explain something. */
  downtimes: readonly IDowntimeCover[];
}
