import type { IWatchingCheck } from './i-watching-check.js';

/** A row of `componentCheck` (F50, appendix §A). */
export interface IComponentCheck extends IWatchingCheck {
  /** The component the check watches. */
  componentId: string;
}
