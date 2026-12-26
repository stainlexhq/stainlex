/**
 * Writes the path a schema that is no model of SDKJSON is declared at in `decls.http`, once for all its uses.
 * Stainlex's own path (F45, R76).
 *
 * @param name - the schema's name: a model's type name or its key among the spec's components, else its JSON pointer.
 * @returns the path, such as `(schema) ErrorDetail`.
 */
export const toSchemaDeclarationPath = (name: string): string => `(schema) ${name}`;
