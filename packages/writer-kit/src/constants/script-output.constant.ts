/**
 * What the generated `scripts/mock` leaves in the SDK's folder: Steady's log, beside the script's
 * own output (`renderMockScriptLines`).
 */
export const mockLogFileName = '.stdy.log';

/** The characters of a regular expression that a pattern means literally. */
const regExpSpecialCharacters = /[.+?^${}()|[\]\\]/g;

/**
 * Reads whether a path is something a generated script produced, or lies inside it.
 *
 * @param path - a POSIX path relative to the output path.
 * @param patterns - the target's patterns (`ITargetWriter.listScriptOutputs`), in `.gitignore`'s form: a
 *   leading slash fixes the pattern to the root, without one its name matches in any folder, and a star is any
 *   text within one name.
 * @returns `true` when a pattern matches the path or a folder above it.
 */
export const isScriptOutput = (path: string, patterns: readonly string[]): boolean =>
  patterns.some((pattern) => {
    const isAtRoot = pattern.startsWith('/');
    const name = (isAtRoot ? pattern.slice(1) : pattern)
      .replace(regExpSpecialCharacters, String.raw`\$&`)
      .replaceAll('*', '[^/]*');
    return new RegExp(`${isAtRoot ? '^' : '(^|/)'}${name}(/|$)`).test(path);
  });
