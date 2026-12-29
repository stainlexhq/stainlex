import { PublicEventState } from '../enums/public-event-state.enum.js';

/** The states in which readers see an incident or a planned downtime, as the `state` columns hold them (F50, appendix 2 §I). */
export const publicEventStates: readonly string[] = Object.values(PublicEventState);
