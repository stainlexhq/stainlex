import type { SchemaObject } from 'ajv';

/**
 * One config key that only stainlex honours, as a feature registers it (design D181, section 2.6).
 */
export interface IStainlexKeyDefinition {
  /**
   * The key's pattern, in the key-ownership syntax: `*` is one name in a user-defined map and `[]` each
   * item of a sequence, for example `mcp.tools[].name`. It must also be in the owning feature page's
   * `stainlex_keys` front-matter.
   */
  readonly keyPattern: string;
  /** The JSON Schema fragment placed at the key's path. Like the Stainless schema, it tightens and never closes. */
  readonly schema: SchemaObject;
  /** Whether the key changes the output today. A key that is not honoured raises `Config/NotYetHonoured`. */
  readonly isHonoured: boolean;
}
