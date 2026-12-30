/** A name an SDK would declare twice in one scope (`describeNameCollisions`). */
export interface IGoNameCollision {
  /** Names the scope and everything that declares the name, for the refusal's description. */
  description: string;
  /** The name and everything that declares it, for the user's message (`IUnwritableShapeOrigin.userDetail`). */
  userDetail: string;
  /** The model that is left out for it (`IGoDeclaredName.ownerModelName`), or `null` when the SDK is. */
  ownerModelName: string | null;
}
