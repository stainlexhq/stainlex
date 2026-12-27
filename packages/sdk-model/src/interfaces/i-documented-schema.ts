import type { TypeReference } from './i-type-reference.js';

/**
 * A schema that is no model of the SDK, as the documentation of the HTTP API shows it (R76).
 */
export interface IDocumentedSchema {
  /** What it consists of; the schemas it refers to are named in it, not written out. */
  type: TypeReference;
  /** Its description, Markdown from the spec, or `null` for none. */
  description: string | null;
}
