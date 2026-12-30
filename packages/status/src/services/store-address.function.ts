import type { IStoreLocation } from '../interfaces/i-store-location.js';

/** An object store's address: group 1 is the scheme and the bucket, group 2 the folder in it. */
const objectStorePattern = /^((?:s3|gs):\/\/[^/]+)(.*)$/;

/** A folder that does not depend on where it is read from: `/…`, `\…` or a drive. */
const absoluteFolderPattern = /^(?:[/\\]|[A-Za-z]:[/\\])/;

/** Follows a folder's path from the root, in lower case, since `./Page` and `./page` are one folder on many disks. */
function toFolderSteps(path: string): string[] {
  const steps: string[] = [];
  for (const step of path.toLowerCase().split(/[/\\]/)) {
    if (step === '..') {
      steps.pop();
    } else if (step !== '' && step !== '.') {
      steps.push(step);
    }
  }
  return steps;
}

/**
 * Names the provider an `s3://` address is opened at. Every address of Amazon's own counts as Amazon, since a bucket's
 * name is taken there once for all regions.
 */
function toProvider(endpoint: string | undefined): string {
  const address = (endpoint ?? '').toLowerCase().replace(/^https?:\/\//, '');
  const [host = ''] = address.split('/', 1);
  return host === '' || host.endsWith('.amazonaws.com') ? 'amazon' : host;
}

/**
 * Splits a store into the steps from its root, a provider or a disk, down to the folder.
 *
 * @param store - the store.
 * @param directory - the absolute folder that a relative one is in.
 * @returns the steps.
 */
function toStoreSteps({ address, endpoint }: IStoreLocation, directory: string): string[] {
  const [, bucket, folder] = objectStorePattern.exec(address) ?? [];
  if (bucket !== undefined && folder !== undefined) {
    const provider = bucket.startsWith('s3:') ? toProvider(endpoint) : 'google';
    return [provider, bucket, ...folder.split('/').filter((step) => step !== '')];
  }
  const path = absoluteFolderPattern.test(address) ? address : `${directory}/${address}`;
  return ['folder', ...toFolderSteps(path)];
}

/**
 * Whether one store is the other, or a folder in it, so that what is written to the first can be read in the second
 * (F50, design part 3 §15). Buckets of one name at two providers are two stores.
 *
 * @param inner - the store that must be private.
 * @param outer - the public store.
 * @param directory - the absolute folder that a store such as `./page` is in.
 * @returns `true` when it is inside.
 */
export function isStoreInside(
  inner: IStoreLocation,
  outer: IStoreLocation,
  directory: string,
): boolean {
  const innerSteps = toStoreSteps(inner, directory);
  return toStoreSteps(outer, directory).every((step, index) => innerSteps[index] === step);
}
