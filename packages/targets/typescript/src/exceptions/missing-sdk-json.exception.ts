/**
 * Raised when the TypeScript writer is asked for an SDK with an MCP server and given no SDKJSON, which the
 * server's docs index is projected from (F31, M8 task 727).
 *
 * @remarks
 * Deliberately not a `DomainException`: core builds SDKJSON for every writer whose `isSdkJsonNeeded` is true,
 * so no user input can cause this. It is a mistake in stainlex, and the CLI exits `3`.
 */
export class MissingSdkJsonException extends Error {
  constructor() {
    super('The TypeScript SDK has an MCP server, but its writer was given no SDKJSON');
    this.name = new.target.name;
  }
}
