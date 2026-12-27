/** The first character of a reserved resource name, `$client` or `$shared`, which a title drops. */
const reservedNamePattern = /^\$/;

/**
 * Writes a config name as SDKJSON's `title`: its words capitalised, a reserved name's `$` dropped,
 * so `card_holders` reads `Card Holders` and `$shared` reads `Shared` (UNCONFIRMED: Stainless's
 * wording; docs-ui only displays it).
 *
 * @param name - the config name, snake_case, or a scheme name in any case.
 * @returns the title.
 */
export function toSdkJsonTitle(name: string): string {
  return name
    .replace(reservedNamePattern, '')
    .split('_')
    .filter((word) => word.length > 0)
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join(' ');
}
