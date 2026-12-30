import type { ILinkedPage, ILinkedPageRead } from '@stainlex/status';

import type { ILinkedPageAnswer } from './i-linked-page-answer.js';

/** A line of the list with what was read of it before. */
export interface IListedPage {
  /** The line. */
  line: ILinkedPage;
  /** What the last reads left; `undefined` while it was never tried. */
  read: ILinkedPageRead | undefined;
}

/** A line that was tried just now. */
export interface ITriedPage extends IListedPage {
  /** What came of it. */
  answer: ILinkedPageAnswer;
  /** When that came, in milliseconds since 1970. */
  triedAtMs: number;
}

/** One minute's reading of the list, while it goes on (F50, hub design H4.1). */
export interface ILinkedPageTurn {
  /** The lines nobody has taken yet, the next one first. */
  waiting: IListedPage[];
  /** What has come so far. */
  tried: ITriedPage[];
  /** What broke in stainlex itself, which must not cost the other lines their turn. */
  faults: unknown[];
  /** Whether the time is over: no other line is begun then. */
  isOver: boolean;
}
