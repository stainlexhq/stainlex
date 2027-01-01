import type { ChangeActorKind } from '../enums/change-actor-kind.enum.js';

/** What a notice comes from (F50, design part 2 §10.2). */
export interface INoticeMaker {
  /** What kind of maker the change has. */
  readonly maker: ChangeActorKind;
  /** The time of the change, in milliseconds since 1970. */
  readonly atMs: number;
}

/** What a notice about an update comes from (F50, design part 2 §10.2). */
export interface INoticeCause extends INoticeMaker {
  /** The update that people are to be told of. */
  readonly updateId: string;
  /** The components that the incident had before the change. Whoever chose one that leaves with it is told of that too. */
  readonly formerComponentIds?: readonly string[];
}

/** Components that join a planned downtime of which nothing new is said (F50, design part 2 §10.3). */
export interface INoticeSpread extends INoticeMaker {
  /** The downtime. */
  readonly incidentId: string;
  /** The components it had before. */
  readonly formerComponentIds: readonly string[];
}
