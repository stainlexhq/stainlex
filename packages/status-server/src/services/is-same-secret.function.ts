/**
 * Compares a secret that came with a request with the true one, in a time that does not tell how much of it was right.
 *
 * @param given - what the request brought.
 * @param expected - the true value.
 * @returns whether they are the same.
 * @remarks
 * Only the length can be told from the time, and that is no secret. A value that is looked up by its hash needs no such
 * comparison: a caller cannot choose the hash, so the time of the lookup says nothing about the value.
 */
export function isSameSecret(given: string, expected: string): boolean {
  if (given.length !== expected.length) {
    return false;
  }
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= given.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}
