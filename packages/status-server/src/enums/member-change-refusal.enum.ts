/** Why a change to a person is not made (F50, design part 2 §9.3). */
export enum MemberChangeRefusal {
  /** The page would have no owner who may come in. */
  lastOwner = 'lastOwner',
  /** Somebody has this email address already. */
  emailTaken = 'emailTaken',
}
