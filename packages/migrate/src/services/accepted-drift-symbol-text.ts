import {
  describeTypeText,
  type ISurfaceSymbol,
  SurfaceExtractionException,
} from '@stainlex/surface';

/** What marks a function type, whose text leaves the parameters' names out and so cannot be parsed back. */
const arrow = '=>';

/**
 * Writes a TypeScript type text as the surface reader does, so a union in which a name was replaced
 * is in order again.
 *
 * @param text - the type text.
 * @returns the normalised text; `text` itself when it holds a function type or is no single type.
 */
function normaliseTypeText(text: string): string {
  if (text === '' || text.includes(arrow)) {
    return text;
  }
  try {
    const type = describeTypeText(text);
    return `${type.text}${type.isNullable ? ' | null' : ''}${type.isUndefinable ? ' | undefined' : ''}`;
  } catch (error) {
    if (error instanceof SurfaceExtractionException) {
      return text;
    }
    throw error;
  }
}

/**
 * Rewrites every type text of a TypeScript symbol.
 *
 * @param symbol - the symbol.
 * @param rewrite - rewrites one type text.
 * @returns the symbol with its own type, its parameters' and its return type rewritten and normalised.
 */
export function rewriteSymbolTypes(
  symbol: ISurfaceSymbol,
  rewrite: (text: string) => string,
): ISurfaceSymbol {
  const write = (text: string): string => normaliseTypeText(rewrite(text));
  return {
    ...symbol,
    typeText: write(symbol.typeText),
    parameters: symbol.parameters.map((parameter) => ({
      ...parameter,
      typeText: write(parameter.typeText),
    })),
    returnTypeText: symbol.returnTypeText === null ? null : write(symbol.returnTypeText),
  };
}
