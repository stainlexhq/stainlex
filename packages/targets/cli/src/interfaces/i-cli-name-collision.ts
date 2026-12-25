/** Two commands, or command groups, the CLI would give one name. */
export interface ICliNameCollision {
  /** The name as the user would type it, for example `accounts list`. */
  commandName: string;
  /** The config path of the one declared first. */
  firstConfigPath: string;
  /** The config path of the one that repeats its name. */
  secondConfigPath: string;
}
