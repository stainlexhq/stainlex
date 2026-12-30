import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';

/**
 * Brings an address a person typed to `https://` and a host (F50, hub design H4.2).
 *
 * @remarks
 * A path, a query and a fragment are dropped: what is read is always the same file of that host. The address is not looked
 * up here; whether it may be called is the guarded fetch's decision, at every request.
 *
 * @param typed - what was typed or pasted, with or without `https://`.
 * @returns the address as it is saved: `https://`, the host in lower case, nothing else.
 * @throws {ChangeRefusedException} when it is not an address, is not `https`, has a user name or a port, or has no host.
 */
export function toLinkedPageAddress(typed: string): string {
  const trimmed = typed.trim();
  const address = URL.parse(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
  const isUsable =
    address !== null &&
    address.protocol === 'https:' &&
    address.hostname !== '' &&
    address.username === '' &&
    address.password === '' &&
    address.port === '';
  if (!isUsable) throw new ChangeRefusedException(ChangeRefusal.linkedAddressUnusable);
  return `https://${address.hostname}`;
}
