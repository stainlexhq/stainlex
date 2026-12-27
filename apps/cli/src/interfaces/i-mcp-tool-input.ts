/**
 * The arguments an agent sends to a tool, already validated against its input schema: a string for a value, a boolean
 * for a flag, a list for a variadic argument or a repeatable option (M11 design v2 §3).
 */
export type IMcpToolInput = Readonly<
  Record<string, string | boolean | readonly string[] | undefined>
>;
