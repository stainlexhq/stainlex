/**
 * Writes the path an error's body is declared at in `decls.http`: by its schema, not by the method, so the methods that
 * share an error share one declaration. Stainlex's own path (F45, M20 task 1573).
 *
 * @param schemaPointer - the JSON pointer of the body's schema.
 * @returns the path, such as `(error) /components/schemas/Problem`.
 */
export const toErrorDeclarationPath = (schemaPointer: string): string => `(error) ${schemaPointer}`;
