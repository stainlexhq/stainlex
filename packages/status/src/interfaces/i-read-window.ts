import type { TypedWindowOutcome } from '../enums/typed-window-outcome.enum.js';
import type { IWindowMoment } from './i-window-moment.js';

/** A typed window that was read (F50, look guide §8.1). The end is always after the start. */
export interface IReadWindow {
  /** Says which outcome this is. */
  readonly outcome: TypedWindowOutcome.window;
  /** The IANA zone the window was typed in. */
  readonly zoneId: string;
  /** When it starts. */
  readonly start: IWindowMoment;
  /** When it ends. */
  readonly end: IWindowMoment;
}
