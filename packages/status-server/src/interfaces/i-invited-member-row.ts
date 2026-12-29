/** A person who may sign in with a link by email, as the database gives them (F50, design part 2 §9.4). */
export interface IInvitedMemberRow {
  /** `member.id`. */
  id: string;
  /** `member.name`. */
  name: string;
  /** `member.email`. */
  email: string;
}
