import { isJsonArray } from '@stainlex/config';
import type { OpenApiSchemaNode } from '@stainlex/openapi';

/**
 * Reads a property schema's `x-stainless-cli-data-alias` (F30, M10 appendix A.23; the reference CLIs'
 * `flagoptions.go:611`): the alternate names the generated CLI accepts in place of the property's
 * wire name in piped YAML or JSON input. Carried only (D31); M10's CLI writer reads it.
 *
 * @param node - the property's schema.
 * @returns the aliases in written order: one name, or each name of a list. The value's shape is
 *   UNCONFIRMED (the reference CLIs show only the resulting `DataAliases []string`), so any other
 *   value, and a list's entries that are not strings, carry none.
 */
export function readCliDataAliases(node: OpenApiSchemaNode): readonly string[] {
  const aliases = typeof node === 'object' ? node['x-stainless-cli-data-alias'] : undefined;
  if (typeof aliases === 'string') {
    return [aliases];
  }
  return isJsonArray(aliases)
    ? aliases.filter((alias): alias is string => typeof alias === 'string')
    : [];
}
