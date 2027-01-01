/** What an IP address is written with. Enough to keep other text out of a log line or a limit's key; no exact check. */
const addressPattern = /^[0-9a-f.:]{2,45}$/i;

/** An IPv4 address with a port, or an address in brackets with or without one, as some proxies write it. */
const addressWithPortPattern = /^(?:\[([^\]]+)\](?::\d+)?|([\d.]+):\d+)$/;

/** How a listener for both versions of IP writes an IPv4 address. */
const mappedAddressPrefix = /^::ffff:(?=[\d.]+$)/i;

/** @returns the entries of `X-Forwarded-For`; none without the header. */
function listEntries(forwardedFor: string | null): string[] {
  return forwardedFor === null ? [] : forwardedFor.split(',').map((entry) => entry.trim());
}

/** @returns the bare address in one entry; `null` when it is not one. */
function readAddress(entry: string): string | null {
  const withPort = addressWithPortPattern.exec(entry);
  const address = (withPort?.[1] ?? withPort?.[2] ?? entry).replace(mappedAddressPrefix, '');
  return addressPattern.test(address) ? address.toLowerCase() : null;
}

/**
 * Finds the IP address of a client behind proxies (F50, design part 3 §15).
 *
 * @param connectionAddress - the address the connection comes from, which nobody can make up.
 * @param forwardedFor - the header `X-Forwarded-For`; `null` when there is none.
 * @param trustedProxies - how many proxies in front of the server are ours: `trustedProxies` of `status.yml`.
 * @returns the address of the client.
 * @remarks
 * Each proxy adds the address it was called from at the end, so only the last entries, one for each proxy of ours, are
 * true. Anything before them is what the caller wrote. An entry that is no address is not believed at all.
 */
export function resolveClientAddress(
  connectionAddress: string,
  forwardedFor: string | null,
  trustedProxies: number,
): string {
  const ownAddress = readAddress(connectionAddress) ?? connectionAddress;
  const entries = listEntries(forwardedFor);
  if (entries.length === 0 || trustedProxies <= 0) {
    return ownAddress;
  }
  const entry = entries.at(-Math.min(trustedProxies, entries.length)) ?? '';
  return readAddress(entry) ?? ownAddress;
}

/**
 * Counts the addresses that the proxies in front of the server have passed on.
 *
 * @param forwardedFor - the header `X-Forwarded-For`; `null` when there is none.
 * @returns how many entries it has.
 */
export function countForwardedAddresses(forwardedFor: string | null): number {
  return listEntries(forwardedFor).length;
}
