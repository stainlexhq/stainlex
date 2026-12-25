/** The first element of a module path that can be downloaded: a host name, in lower case, with a dot. */
const hostPattern = /^[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)+$/u;

/** Any other element: ASCII letters, digits, `-`, `.`, `_` and `~`, with no dot at either end. */
const elementPattern = /^[\w~-](?:[\w.~-]*[\w~-])?$/u;

/** What an element may not be, up to its first dot: a name Windows reserves, or a short name such as `ab~1`. */
const reservedElementPattern = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9]|[^.]*~\d+)(?:\.|$)/iu;

/** A major-version element that Go does not allow last: `v0`, `v1`, or one with a leading zero. */
const badMajorSuffixPattern = /^v(?:0\d*|1)$/u;

/**
 * Whether Go allows a module path (go.dev/ref/mod, "Module paths").
 *
 * @param path - the path.
 * @returns whether a module of this path can be required and installed.
 */
export const isModulePathAllowed = (path: string): boolean => {
  const [host = '', ...elements] = path.split('/');
  return (
    hostPattern.test(host) &&
    elements.every(
      (element) => elementPattern.test(element) && !reservedElementPattern.test(element),
    ) &&
    !badMajorSuffixPattern.test(elements.at(-1) ?? '')
  );
};
