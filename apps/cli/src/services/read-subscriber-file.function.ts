import { readFile, stat } from 'node:fs/promises';

import type { IOwnerWords } from '@stainlex/core';

import { StatusCommandRefusedException } from '../exceptions/status-command-refused.exception.js';
import type { IStatusSubscribersImportCommandOptions } from '../interfaces/i-status-subscribers-command-options.js';

const megabyte = 1024 * 1024;

/** The largest file that is read: some hundred thousand people. All of it is in memory. */
const largestFileMegabytes = 32;

/**
 * Reads a file with subscribers.
 *
 * @param path - the file.
 * @returns its bytes.
 * @throws {StatusCommandRefusedException} when there is no such file, or it is too large.
 */
export async function readSubscriberFile(path: string): Promise<Uint8Array> {
  const size = await stat(path).then(
    (file) => (file.isFile() ? file.size : null),
    () => null,
  );
  if (size === null) {
    throw new StatusCommandRefusedException(
      `There is no file ${path}. In a container, copy it there first: docker compose cp list.csv status:/tmp/list.csv.`,
    );
  }
  if (size > largestFileMegabytes * megabyte) {
    throw new StatusCommandRefusedException(
      `The file has more than ${String(largestFileMegabytes)} MB. Split it into several, each with the first line.`,
    );
  }
  return readFile(path);
}

/**
 * Reads what an owner says of a whole list.
 *
 * @param options - the flags of the command.
 * @returns it; `null` without any of the three flags.
 * @throws {StatusCommandRefusedException} when only some of them are there.
 */
export function readOwnerWords({
  confirmedAt,
  consent,
  owner,
}: IStatusSubscribersImportCommandOptions): IOwnerWords | null {
  if (owner === undefined && consent === undefined && confirmedAt === undefined) return null;
  if (owner === undefined || consent === undefined || confirmedAt === undefined) {
    throw new StatusCommandRefusedException(
      '--owner, --consent and --confirmed-at belong together: who stands for the list, how these people agreed, and by which day.',
    );
  }
  return { email: owner, text: consent, confirmedOn: confirmedAt };
}
