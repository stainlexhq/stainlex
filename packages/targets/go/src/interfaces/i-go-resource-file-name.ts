/** A written resource and the name its files would take, before any clash (M8 task 736). */
export interface IGoResourceFileName {
  /** The resource's config path, such as `accounts.cards`. */
  path: string;
  /** Its type prefix lower-cased, such as `accountcard`. */
  stem: string;
  /** Whether that name is its own as the config writes it, which goes before one that only becomes it. */
  isOwnName: boolean;
}
