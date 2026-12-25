/**
 * The keys that generate something themselves and are not honoured yet, although a key below them is.
 *
 * @remarks
 * A container above an honoured key is otherwise never a finding: `client_settings` only groups its keys. Setting
 * `mcp_server` writes a server, whose code tool does not run code yet, so the build must still say so (R48). M9 task 740,
 * which honours `mcp_server` itself, takes it off this list.
 */
export const partlyHonouredKeys: readonly string[] = ['targets.typescript.options.mcp_server'];
