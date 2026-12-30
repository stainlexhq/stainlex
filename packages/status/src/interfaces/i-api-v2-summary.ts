import type { IApiV2Component } from './i-api-v2-component.js';
import type { IApiV2Incident } from './i-api-v2-incident.js';
import type { IApiV2LinkedPage } from './i-api-v2-linked-page.js';
import type { IApiV2Maintenance } from './i-api-v2-maintenance.js';
import type { IApiV2Page } from './i-api-v2-page.js';
import type { IApiV2Status } from './i-api-v2-status.js';

/** `/api/v2/summary.json`, with Statuspage's keys (F50, raw 15 §9.1). */
export interface IApiV2Summary {
  /** The page. */
  page: IApiV2Page;
  /** Every component and group on the page. */
  components: IApiV2Component[];
  /** The incidents that are not over. */
  incidents: IApiV2Incident[];
  /** The maintenances that are planned or running. */
  scheduled_maintenances: IApiV2Maintenance[];
  /** The status of the page as a whole. */
  status: IApiV2Status;
  /** The other status pages that this one lists; left out when it lists none, as Statuspage has no such key. */
  linked_pages?: IApiV2LinkedPage[];
}
