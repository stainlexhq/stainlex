import type { ChangeActorKind } from '../enums/change-actor-kind.enum.js';

/** Who makes a change, as the change log names them (F50, design part 1 §4.2). */
export interface IChangeActor {
  /** What kind of actor it is. */
  kind: ChangeActorKind;
  /** The id of the member or the API key; `null` for an actor that has none, such as the clock. Never an address. */
  id: string | null;
}
