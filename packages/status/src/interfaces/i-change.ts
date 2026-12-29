import type { IChangeActor } from './i-change-actor.js';
import type { IChangeTarget } from './i-change-target.js';
import type { IChangeText } from './i-change-text.js';

/** One change as its maker describes it, before it is written (F50, design part 1 §4.2). */
export interface IChange {
  /**
   * The change's own id, made once: when the form was opened, or by the API's caller. Every repeat of the request
   * carries the same one, and the same action, target and texts: with others it is a different change, and refused.
   */
  id: string;
  /** The page it belongs to. */
  pageId: string;
  /** Who makes it. */
  actor: IChangeActor;
  /** What is done, as a word the change log shows, such as `addUpdate`. */
  action: string;
  /** What it is done to. */
  target: IChangeTarget;
  /** What the maker typed or chose: kept in the log, and given back when the change cannot be made as it stands. */
  writtenTexts: readonly IChangeText[];
}
