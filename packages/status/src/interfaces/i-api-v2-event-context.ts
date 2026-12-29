import type { TimeWriter } from '../services/offset-time.function.js';
import type { IApiV2Component } from './i-api-v2-component.js';
import type { ISitePage } from './i-site-page.js';

/** What the events of the `/api/v2` files are mapped with (F50, task 1766). */
export interface IApiV2EventContext {
  /** The page they are on. */
  page: ISitePage;
  /** The components and groups on the page, mapped, by id. */
  componentsById: ReadonlyMap<string, IApiV2Component>;
  /** Writes a time. */
  writeTime: TimeWriter;
}
