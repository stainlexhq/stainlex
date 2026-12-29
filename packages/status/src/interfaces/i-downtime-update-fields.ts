import type { IIncidentUpdateFields } from './i-incident-update-fields.js';

/** What a maker says in an update of a planned downtime. Its components are the downtime's own (F50, SP-53). */
export type IDowntimeUpdateFields = Omit<IIncidentUpdateFields, 'components'>;
