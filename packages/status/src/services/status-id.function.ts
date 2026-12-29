import type { IRandom } from '@stainlex/writer-kit';

/** The characters of an id, as in Statuspage's. */
const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** An id's length, as in Statuspage's, so that imported ids fit. */
const idLength = 12;

/**
 * Makes an id for a row, a change or a lease's holder (F50, appendix §A).
 *
 * @param random - the source of the id's characters. An id is no secret: it must not give access to anything.
 * @returns 12 lower-case letters and digits.
 */
export function createStatusId(random: IRandom): string {
  return Array.from({ length: idLength }, () =>
    alphabet.charAt(Math.floor(random.nextFloat() * alphabet.length)),
  ).join('');
}
