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
 * Splits a store's address into the steps from its root, a bucket or a disk, down to the folder.
 *
 * @param address - the address, as `status.yml` has it.
 * @param directory - the absolute folder that a relative one is in.
 * @returns the steps.
 */
function toStoreSteps(address: string, directory: string): string[] {
  const [, bucket, folder] = objectStorePattern.exec(address) ?? [];
  if (bucket !== undefined && folder !== undefined) {
    return [bucket, ...folder.split('/').filter((step) => step !== '')];
  }
  const path = absoluteFolderPattern.test(address) ? address : `${directory}/${address}`;
  return ['folder', ...toFolderSteps(path)];
}

/**
 * Whether one store is the other, or a folder in it, so that what is written to the first can be read in the second
 * (F50, design part 3 §15).
 *
 * @param inner - the store that must be private.
 * @param outer - the public store.
 * @param directory - the absolute folder that a store such as `./page` is in.
 * @returns `true` when it is inside. The endpoint is not looked at: two buckets of one name at two providers count as
 *   one, which errs on the safe side.
 */
export function isStoreInside(inner: string, outer: string, directory: string): boolean {
  const innerSteps = toStoreSteps(inner, directory);
  return toStoreSteps(outer, directory).every((step, index) => innerSteps[index] === step);
}
