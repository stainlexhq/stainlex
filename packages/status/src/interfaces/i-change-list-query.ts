import type { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import type { IListedChange } from './i-listed-change.js';

/** Which part of the change log a list asks for (F50, design appendix §D, screen 9). */
export interface IChangeListQuery {
  /** What the changes may be about. */
  targetKinds: readonly ChangeTargetKind[];
  /** The most there may be. */
  limit: number;
  /** The last one of the list before this one, to go on after it; left out for the first list. */
  after?: Pick<IListedChange, 'atMs' | 'place'>;
}
