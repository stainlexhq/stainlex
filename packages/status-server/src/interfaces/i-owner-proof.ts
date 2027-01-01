/** What an owner says of a whole list: the proof for each of its rows that has none of its own (F50, design part 3 §13). */
export interface IOwnerProof {
  /** The id of the owner. */
  ownerId: string;
  /** How these people agreed, in the owner's own words. */
  text: string;
  /** By when all of them had, in milliseconds since 1970. */
  confirmedAt: number;
}
