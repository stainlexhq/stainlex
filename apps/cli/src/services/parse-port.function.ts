import { InvalidArgumentError } from 'commander';

/**
 * Reads a flag that is a port.
 *
 * @param text - the flag's value.
 * @returns the port.
 * @throws InvalidArgumentError, a usage error (exit `2`), when it is not a whole number from 0 to 65535.
 */
export function parsePort(text: string): number {
  const port = Number(text);
  if (text === '' || !Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new InvalidArgumentError('Expected a whole number from 0 to 65535.');
  }
  return port;
}
