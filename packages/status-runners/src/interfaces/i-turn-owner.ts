/** Whose turn a waiting writer sees, and for how long (F50, design part 1 §5.1). */
export interface ITurnOwner {
  /** The name of the owner's file in `turn`; `null` when nobody has the turn. */
  name: string | null;
  /** How many looks in a row saw this same owner. */
  looks: number;
}
