import type { IClock, IRandom } from '@stainlex/writer-kit';

/** Crockford's base 32, which sorts in ASCII order: a ULID's alphabet. */
const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** The characters of the time part: 48 bits of milliseconds, as a ULID has. */
const timeLength = 10;

/** The characters of the random part: 80 bits, as a ULID has. */
const randomLength = 16;

/**
 * Makes a run's id: a ULID-style string, 26 characters, that sorts by start time (F48 M17, design §3.2).
 *
 * @remarks
 * Time and randomness come only through the two ports, so a spec under a fake clock and a seeded random gets the same
 * id every time. Two runs in one millisecond differ in the random part only, and then sort arbitrarily.
 *
 * @param clock - the run's start time.
 * @param random - the random part.
 * @returns ten time characters, then sixteen random ones.
 */
export function createRunId(clock: IClock, random: IRandom): string {
  let remaining = clock.now().getTime();
  let time = '';
  for (let at = 0; at < timeLength; at += 1) {
    time = `${alphabet.charAt(remaining % alphabet.length)}${time}`;
    remaining = Math.floor(remaining / alphabet.length);
  }
  let suffix = '';
  for (let at = 0; at < randomLength; at += 1) {
    suffix += alphabet.charAt(Math.floor(random.nextFloat() * alphabet.length));
  }
  return `${time}${suffix}`;
}
