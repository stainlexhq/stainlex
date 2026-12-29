import type { IApiV2Component } from './i-api-v2-component.js';
import type { IApiV2Incident } from './i-api-v2-incident.js';
import type { IApiV2Summary } from './i-api-v2-summary.js';

/** What one `/api/v2` file holds: the page, and one or more parts of the summary, or a single thing (F50, raw 15 §9.1). */
export interface IApiV2Content
  extends Pick<IApiV2Summary, 'page'>, Partial<Omit<IApiV2Summary, 'page'>> {
  /** The incident of `incidents/<id>.json`. */
  incident?: IApiV2Incident;
  /** The component or group of `components/<id>.json`. */
  component?: IApiV2Component;
}
