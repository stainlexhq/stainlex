import type { ISiteEvent } from './i-site-event.js';

/** The model's events, by where the front page puts them (F50 look §4). */
export interface IPageEvents {
  /** Incidents that are not over, in the model's order. */
  openIncidents: ISiteEvent[];
  /** Downtime that runs. */
  runningDowntime: ISiteEvent[];
  /** Downtime planned for the next 7 days, or whose time has come, the next one first. */
  soonDowntime: ISiteEvent[];
  /** Downtime planned for later, the next one first. */
  laterDowntime: ISiteEvent[];
  /** What ended in the last 14 days, the newest end first. */
  pastEvents: ISiteEvent[];
}
