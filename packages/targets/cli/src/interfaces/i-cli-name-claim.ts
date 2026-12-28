/** One resource or command that needs a Go name of its own. */
export interface ICliNameClaim {
  /** The config names that reach it, joined by dots: unique, and the order ties are settled in. */
  configPath: string;
  /** The name it would have if no other claimed it. */
  name: string;
  /** Whether that name is its own as the config writes it, which goes before one that only becomes it. */
  isOwnName: boolean;
}
