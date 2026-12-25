/**
 * How a CLI command takes a request body (M10 817): the conformance driver passes the scenario's body
 * through flags or through standard input, as the command map says.
 */
export enum CliBodyInput {
  flags = 'flags',
  stdin = 'stdin',
}
