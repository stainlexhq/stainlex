import type { IAcceptedDriftGroup } from './i-accepted-drift-group.js';

/** What one accepted kind means, whatever differences are of it. */
export type IAcceptedDriftMeaning = Omit<IAcceptedDriftGroup, 'items'>;
