import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';

/** @returns whether a host is one the guarded fetch would never call: no dot, an address in numbers, `localhost` or a wildcard. */
function isHostRefused(host: string): boolean {
  const labels = host.split('.');
  const isNumeric = /^(0x[\da-f]*|\d+)$/i.test(labels.at(-1) ?? '');
  const isLocal = host === 'localhost' || host.endsWith('.localhost');
  return labels.length < 2 || labels.includes('') || isNumeric || isLocal || /[*[\]:]/.test(host);
}

/** @returns whether an address has the scheme, no user name, no port and the host that a line may have. */
function isAddressUsable(address: URL, host: string): boolean {
  const isPlain = address.username === '' && address.password === '' && address.port === '';
  return ['https:', 'http:'].includes(address.protocol) && isPlain && !isHostRefused(host);
}

/**
 * Brings an address a person typed to `https://` and a host (F50, hub design H4.2).
 *
 * @remarks
 * `http://` becomes `https://`; a path, a query, a fragment and a final dot are dropped: what is read is always the same file
 * of that host. A link only is called by readers' browsers, and a line that is read is called by the guarded fetch, so
 * whatever the guarded fetch would refuse by its name is refused here, once, with a reason: a name without a dot, `localhost`,
 * an address in numbers in any form, a wildcard. Whether the host's own addresses are public is the guarded fetch's decision,
 * at every request.
 *
 * @param typed - what was typed or pasted, with or without a scheme.
 * @returns the address as it is saved: `https://`, the host in lower case, nothing else.
 * @throws {ChangeRefusedException} when it is not an address that can be read, has another scheme, a user name or a port.
 */
export function toLinkedPageAddress(typed: string): string {
  const trimmed = typed.trim();
  const address = URL.parse(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
  const host = address?.hostname.replace(/\.$/, '') ?? '';
  if (address === null || !isAddressUsable(address, host)) {
    throw new ChangeRefusedException(ChangeRefusal.linkedAddressUnusable);
  }
  return `https://${host}`;
}
