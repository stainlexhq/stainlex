/**
 * The JSON Schema of one property of a tool's input: a positional argument, an option or a global flag of the command
 * the tool runs (M11 design v2 §3).
 */
export interface IMcpToolPropertySchema {
  /** `boolean` for a flag, `string` for a value, `array` for a variadic argument or a repeatable option. */
  type: 'string' | 'boolean' | 'array';
  /** The argument's or option's help text, when it has one. */
  description?: string;
  /** The values the option accepts, when the code restricts them. */
  enum?: string[];
  /** The schema of each value of an `array`. */
  items?: Pick<IMcpToolPropertySchema, 'type' | 'enum'>;
  /** What a flag means when the property is left out: `true` for a negated flag such as `--no-excerpts`. */
  default?: boolean;
}
