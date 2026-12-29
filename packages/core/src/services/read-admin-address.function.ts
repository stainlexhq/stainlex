import { StatusAdminAddressRefusedException } from '../exceptions/status-admin-address-refused.exception.js';

/**
 * Reads the address of the admin (F50, design appendix §C).
 *
 * @param typed - `--admin`, or `adminUrl` of `status.yml`.
 * @returns the address without a slash at its end.
 * @throws {StatusAdminAddressRefusedException} for anything but the address of a web server. A name and a password in it are
 *   refused, because they would be printed with it.
 */
export function readAdminAddress(typed: string): string {
  const url = URL.canParse(typed) ? new URL(typed) : null;
  if (url === null || !['http:', 'https:'].includes(url.protocol)) {
    throw new StatusAdminAddressRefusedException(
      'It must be like https://status-admin.example.com. Name it with --admin, or as adminUrl in status.yml.',
    );
  }
  if (`${url.username}${url.password}${url.search}${url.hash}` !== '') {
    throw new StatusAdminAddressRefusedException(
      'It must have no name, no password and nothing after a ? or a #.',
    );
  }
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
}
