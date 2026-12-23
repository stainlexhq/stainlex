import type { IRandom } from '@stainlex/writer-kit';

/** One full turn of a 32-bit word, plus one: the divisor that maps a 32-bit draw into `[0, 1)`. */
const floatResolution = 2 ** 32;

/**
 * A deterministic `IRandom`: mulberry32 over a 32-bit seed, the generator the converter spike used (1400). The same
 * seed always yields the same sequence, so a conversion that draws from it is reproducible.
 *
 * @remarks
 * Neither `CryptoRandom` (core) nor `GlobalRandom` (monitor) can be seeded; both exist to be unpredictable, which is
 * the opposite of what the converter's faker needs.
 */
export class SeededRandom implements IRandom {
  private state: number;

  /**
   * @param seed - any integer; only its low 32 bits count.
   */
  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  /**
   * @returns the next number of the sequence, in `[0, 1)`.
   */
  nextFloat(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let word = this.state;
    word = Math.imul(word ^ (word >>> 15), word | 1);
    word ^= word + Math.imul(word ^ (word >>> 7), word | 61);
    return ((word ^ (word >>> 14)) >>> 0) / floatResolution;
  }
}
