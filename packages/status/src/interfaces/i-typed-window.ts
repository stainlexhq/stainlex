import type { ITypedLength } from './i-typed-length.js';
import type { ITypedMoment } from './i-typed-moment.js';
import type { ITypedWindowContext } from './i-typed-window-context.js';

/** The fields of a form that ask for a window, before they are read (F50, look guide §8.1). */
export interface ITypedWindow extends ITypedWindowContext {
  /** When it starts. */
  readonly start: ITypedMoment;
  /** When it ends: a length, or a date and a time of its own. */
  readonly end: ITypedLength | ITypedMoment;
}
