import type { IComponent } from './i-component.js';

/** The fields SQLite holds as 0 or 1. */
type SwitchField = 'isUptimeShown' | 'isShownOnlyWhenDegraded' | 'isAutomatic' | 'isAutomaticTold';

/** A component as a query gives it (F50, appendix §A). */
export interface IComponentRow extends Omit<IComponent, SwitchField>, Record<SwitchField, number> {}
