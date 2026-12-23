import { ModelWireUse } from '@stainlex/sdk-model';

import type { IOutputFile } from '../interfaces/i-output-file.js';
import type { ISurfacePosition } from '../interfaces/i-surface-position.js';

/**
 * Where every writer writes the positions of its SDK's public data declarations, relative to the
 * output root (F41, design 3 §10.2; the name is confirmed on the M18 names page). It travels with the
 * output, because the release flow reads the SDK from git trees, not from a build.
 */
export const surfacePositionsFilePath = '.stainlex/surface-positions.json';

/**
 * Builds the surface-positions sidecar: one JSON object from each declaration's path to its
 * position, keys in ordinal order, two-space indented, with a trailing LF (P3).
 *
 * @remarks
 * A path recorded twice with two positions (a name two declarations share through re-exports) is
 * `both`, the position that judges it most strictly.
 *
 * @param positions - the declarations' positions, in any order, possibly repeated.
 * @returns the sidecar file.
 */
export function buildSurfacePositionsFile(positions: readonly ISurfacePosition[]): IOutputFile {
  const positionsByPath = new Map<string, ModelWireUse>();
  for (const { path, position } of positions) {
    const recorded = positionsByPath.get(path);
    positionsByPath.set(
      path,
      recorded === undefined || recorded === position ? position : ModelWireUse.both,
    );
  }
  const sortedPaths = [...positionsByPath.keys()].sort((left, right) =>
    left < right ? -1 : Number(left > right),
  );
  const content = Object.fromEntries(
    sortedPaths.map((path) => [path, positionsByPath.get(path) ?? ModelWireUse.both]),
  );
  return { path: surfacePositionsFilePath, content: `${JSON.stringify(content, null, 2)}\n` };
}
