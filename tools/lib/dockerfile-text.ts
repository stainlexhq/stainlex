import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const repositoryRoot = join(import.meta.dirname, '..', '..');

/**
 * Reads a repository file as text.
 *
 * @param relativePath - the path from the repository root.
 * @returns the file's text.
 */
export function readRepositoryFile(relativePath: string): string {
  return readFileSync(join(repositoryRoot, relativePath), 'utf8');
}

/**
 * Keeps the lines of a Dockerfile that do something.
 *
 * @param dockerfile - the file's text.
 * @returns its instruction lines: comments and blank lines dropped.
 */
export function readInstructions(dockerfile: string): string {
  return dockerfile
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.trimStart().startsWith('#'))
    .join('\n');
}

/**
 * Lists what the stages of a Dockerfile build on.
 *
 * @param instructions - its instruction lines.
 * @returns the image of each `FROM`, in order.
 */
export function listBaseImages(instructions: string): string[] {
  return [...instructions.matchAll(/^FROM (?:--platform=\S+ )?(\S+)/gmu)].map(
    (match) => match[1] ?? '',
  );
}

/**
 * Lists the files a Dockerfile takes from its build context.
 *
 * @param instructions - its instruction lines.
 * @returns the source of each `COPY` that is not from another stage, and of each bind mount.
 */
export function listContextSources(instructions: string): Array<string | undefined> {
  return [
    ...instructions.matchAll(/^COPY (?!--from=)(?:--\S+ )*(\S+) /gmu),
    ...instructions.matchAll(/--mount=type=bind,source=([^,\s]+)/gu),
  ].map((match) => match[1]);
}
