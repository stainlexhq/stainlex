import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import type { IOutputFile } from '@stainlex/writer-kit';

/** The template's sources: only TypeScript files ship, so no stray config or note reaches a fixture. */
const templateSourceSuffix = '.ts';

/** The template's own unit tests. They test the template here and never ship. */
const templateSpecSuffix = '.spec.ts';

/**
 * The template's type drift check against the generator packages, with its own tsconfig. It runs in
 * this repository only and never ships.
 */
const mirroredTypesDirectory = 'mirrored-types/';

/**
 * Reads the shipped files of a conformance driver template: every `.ts` file under its directory except
 * its specs and `mirrored-types/`.
 *
 * @param templateDirectory - the template's directory.
 * @param outputDirectory - where its files go, relative to the fixture root, such as `conformance/src`.
 * @returns the files at `<output directory>/<path inside the template>`, LF only.
 */
export function readConformanceTemplate(
  templateDirectory: string,
  outputDirectory: string,
): IOutputFile[] {
  return readdirSync(templateDirectory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      relative(templateDirectory, join(entry.parentPath, entry.name)).split(sep).join('/'),
    )
    .filter(
      (path) =>
        path.endsWith(templateSourceSuffix) &&
        !path.endsWith(templateSpecSuffix) &&
        !path.startsWith(mirroredTypesDirectory),
    )
    .map((path) => ({
      path: `${outputDirectory}/${path}`,
      content: readFileSync(join(templateDirectory, path), 'utf8').replace(/\r\n/g, '\n'),
    }));
}
