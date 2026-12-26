/**
 * The members one target's SDK leaves out, by their dotted paths in the SDK model (M8 task 733): what
 * a dependent target copies from its dependency's model before it is inspected.
 */
export interface IExcludedMembers {
  /** Each excluded resource's path from the client, for example `accounts.cards`. */
  resourcePaths: ReadonlySet<string>;
  /** Each excluded method's resource path and name: `accounts.cards.list`, or `$client.health`. */
  methodPaths: ReadonlySet<string>;
  /** Each excluded declared model's `name`. */
  modelNames: ReadonlySet<string>;
}
