import type { TypedWindowOutcome } from '../enums/typed-window-outcome.enum.js';
import type { IWindowMoment } from './i-window-moment.js';

/** A typed date and time that were read (F50, look guide §8.1), where no window is asked for. */
export interface IReadMoment {
  /** Says which outcome this is. */
  readonly outcome: TypedWindowOutcome.moment;
  /** The IANA zone it was typed in. */
  readonly zoneId: string;
  /** When it is. */
  readonly at: IWindowMoment;
}
