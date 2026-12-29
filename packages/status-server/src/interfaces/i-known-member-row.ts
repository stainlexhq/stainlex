/** A person the database already has, as the matching of a sign-in needs them (F50, design part 2 §9.3). */
export interface IKnownMemberRow {
  /** `member.id`. */
  id: string;
  /** `member.disabledAt`; `null` for a person who may sign in. */
  disabledAt: number | null;
}
