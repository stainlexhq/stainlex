import { localTryUrls } from '../constants/status-init-files.constant.js';
import { InitOptionInvalidException } from '../exceptions/init-option-invalid.exception.js';
import type { IStatusInitAddresses } from '../interfaces/i-status-init-addresses.js';
import type { IStatusInitOptions } from '../interfaces/i-status-init-options.js';

/** An object store, with nothing in it that YAML or a shell reads as more than text. */
const objectStorePattern = /^(?:s3|gs):\/\/[\w.-]+(?:\/[\w./-]*)?$/;

/**
 * A folder below the current one. The current folder itself is refused, because `.env` is in it; so is any other, because
 * the containers see only what is mounted from here.
 */
const innerFolderPattern = /^\.(?:\/\w[\w.-]*)+\/?$/;

/** One label of a host name. */
const hostLabelPattern = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

/** The longest host name there is. */
const longestHostName = 253;

/** Whether a text is a public host name: two labels at least, and no IP address, since a certificate needs a name. */
function isHostName(text: string): boolean {
  const labels = text.split('.');
  return (
    text.length <= longestHostName &&
    labels.length > 1 &&
    labels.every((label) => hostLabelPattern.test(label)) &&
    /[a-z]/.test(labels.at(-1) ?? '')
  );
}

/** Reads the host name of one option; `https://` and a slash at the end are what a browser's address bar adds. */
function readUrl(option: string, text: string, example: string): string {
  const host = text
    .trim()
    .toLowerCase()
    .replace(/^https:\/\//, '')
    .replace(/\/$/, '');
  if (!isHostName(host)) {
    throw new InitOptionInvalidException(option, `Write a host name alone, such as ${example}.`);
  }
  return `https://${host}`;
}

/** Refuses a store that is neither an object store nor a folder below the current one. */
function assertUsableStore(store: string): void {
  if (!innerFolderPattern.test(store) && !objectStorePattern.test(store)) {
    throw new InitOptionInvalidException(
      '--store',
      'Write s3://<bucket> or gs://<bucket>, with a folder after it if you like, or a folder inside this one, such as ./page. Keys are never part of it.',
    );
  }
}

/**
 * Checks the options of `status init` and gives the addresses of `status.yml` (F50, design part 1 §0.1).
 *
 * @param options - what the person typed.
 * @returns the addresses. With a folder as the store and no names, they are on this machine.
 * @throws InitOptionInvalidException when the store or a name cannot be used, a name is missing, or both are the same.
 */
export function resolveInitAddresses({
  page,
  admin,
  store,
}: IStatusInitOptions): IStatusInitAddresses {
  assertUsableStore(store);
  if (store.startsWith('./') && page === null && admin === null) {
    return { publicUrl: localTryUrls.page, adminUrl: localTryUrls.admin, publishTo: store };
  }
  const publicUrl = readUrl('--page', page ?? '', 'status.example.com');
  const adminUrl = readUrl('--admin', admin ?? '', 'status-admin.example.net');
  if (publicUrl === adminUrl) {
    throw new InitOptionInvalidException(
      '--admin',
      'The page and the admin need two names, better on two domains.',
    );
  }
  return { publicUrl, adminUrl, publishTo: store };
}
