/** A command or a command group with the name the user types. */
export interface ICliNamedMember {
  /** The name as typed, for example `accounts list`. */
  commandName: string;
  /** The config path of the method or resource it comes from. */
  configPath: string;
}
