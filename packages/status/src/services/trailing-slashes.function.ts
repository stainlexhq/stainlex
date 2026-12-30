/**
 * Removes every `/` at the end of an address, before a path is joined to it.
 *
 * @remarks
 * It walks back from the end once. The pattern `/\/+$/` tries a run of slashes that is not at the end again from each of its
 * slashes, so its time grows with the square of the run (CodeQL `js/polynomial-redos`). A `\` stays, unlike in the monitor's
 * `trimTrailingSeparators`: in an address it is part of a name.
 *
 * @param address - the address, or the folder in a store.
 * @returns it without the slashes; empty when it is only slashes.
 */
export function removeTrailingSlashes(address: string): string {
  let end = address.length;
  while (end > 0 && address[end - 1] === '/') {
    end -= 1;
  }
  return address.slice(0, end);
}
