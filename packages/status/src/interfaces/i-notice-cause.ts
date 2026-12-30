import type { ChangeActorKind } from '../enums/change-actor-kind.enum.js';

/** What a notice about an update comes from (F50, design part 2 §10.2). */
export interface INoticeCause {
  /** What kind of maker the change has. */
  readonly maker: ChangeActorKind;
  /** The update that people are to be told of. */
  readonly updateId: string;
  /** The time of the change, in milliseconds since 1970. */
  readonly atMs: number;
}
