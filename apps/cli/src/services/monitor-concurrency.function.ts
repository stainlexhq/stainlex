import { InvalidArgumentError } from 'commander';

/**
 * Reads one `--concurrency`.
 *
 * @param text - the flag's value.
 * @returns the number of checks one run executes at once.
 * @throws InvalidArgumentError, a usage error (exit `2`), when it is not a whole number from 1.
 */
export function parseMonitorConcurrency(text: string): number {
  const concurrency = Number(text);
  if (text === '' || !Number.isInteger(concurrency) || concurrency < 1) {
    throw new InvalidArgumentError('Expected a whole number from 1.');
  }
  return concurrency;
}
