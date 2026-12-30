import type { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import type { ChangeTargetKind } from '../enums/change-target-kind.enum.js';

/** One row of the `change` table as a query gives it (F50, appendix §A). */
export interface IChangeRow {
  /** The change's own id. */
  readonly id: string;
  /** The page it belongs to. */
  readonly pageId: string;
  /** When it was written, in milliseconds since 1970. */
  readonly at: number;
  /** What kind of actor made it. */
  readonly actorKind: ChangeActorKind;
  /** The actor's id, if it has one. */
  readonly actorId: string | null;
  /** What was done. */
  readonly action: string;
  /** What kind of thing it was done to. */
  readonly targetKind: ChangeTargetKind;
  /** That thing's id. */
  readonly targetId: string;
  /** An `IChangeDetail` as JSON. */
  readonly detailJson: string;
}
