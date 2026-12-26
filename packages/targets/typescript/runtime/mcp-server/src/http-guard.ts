import { isIP } from 'node:net';

import { HttpRefusal } from './http-refusal.js';

/** A name or an address, with or without a port. */
const hostPattern = /^(?:[\w.-]+|\[[\da-f:.]+\])(?::\d+)?$/i;

/** Gives the name in a `Host` header, without its port or the brackets of an IPv6 address; none if it is not valid. */
function toHostName(host: string): string {
  const url = `http://${host}`;
  return hostPattern.test(host) && URL.canParse(url) ? new URL(url).hostname.replace(/^\[|\]$/g, '') : '';
}

/**
 * Checks that a request is addressed to this server.
 *
 * A page in a browser can have a name of its own point to this machine, and then send requests here as if to itself
 * (DNS rebinding). The browser still says that name in `Host`. An IP address cannot be pointed anywhere else, so it
 * always passes, as `localhost` does.
 *
 * @param hosts the values of the `Host` header.
 * @param ownNames the names this server is reached under besides, in lower case.
 * @throws HttpRefusal for any other name, or none.
 */
export function checkHost(hosts: readonly string[] | undefined, ownNames: readonly string[]): void {
  const name = hosts?.length === 1 ? toHostName(hosts[0] ?? '') : '';
  if (name === '' || (isIP(name) === 0 && name !== 'localhost' && !ownNames.includes(name))) {
    throw new HttpRefusal(
      403,
      'This server does not know itself under the name in the Host header. Whoever runs it can give its address with --public-url.',
    );
  }
}

/**
 * Checks that a request does not come from a page of another site. Only browsers send `Origin`, so a request without it
 * passes.
 *
 * @param origins the values of the `Origin` header.
 * @param allowedOrigins the origins the operator allows.
 * @returns the origin, when the request has one.
 * @throws HttpRefusal for an origin that is not allowed, `null` included.
 */
export function checkOrigin(
  origins: readonly string[] | undefined,
  allowedOrigins: readonly string[],
): string | undefined {
  if (origins === undefined) {
    return undefined;
  }
  const [origin = ''] = origins;
  if (origins.length !== 1 || !allowedOrigins.includes(origin)) {
    throw new HttpRefusal(
      403,
      'This server does not take requests from pages of this origin. Whoever runs it can allow the origin with --allowed-origins.',
    );
  }
  return origin;
}

/** Whether only programs on this machine can reach an address. */
export function isLoopback(address: string): boolean {
  return address === '::1' || /^(?:::ffff:)?127\./i.test(address);
}
