/**
 * The extension prefixes stainlex reads (D186): `x-stainless-` is the Stainless spelling, read for
 * ever and unchanged, and `x-stainlex-` is stainlex's own. A name under either that nothing
 * catalogues is probably a typo (`Config/UndocumentedKey`). There is no alias between the two.
 */
export const readExtensionPrefixes: readonly string[] = ['x-stainless-', 'x-stainlex-'];

/**
 * The other vendors' extension prefixes. `stainlex init` converts them to config once; `build` never
 * reads them, and says so once per prefix (`Import/ForeignAnnotationsUnread`, a Note).
 */
export const foreignExtensionPrefixes: readonly string[] = ['x-fern-', 'x-speakeasy-'];
