import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { ModelWireUse } from '@stainlex/sdk-model';
import { surfacePositionsFilePath } from '@stainlex/writer-kit';

import { SurfaceExtractionException } from '../exceptions/surface-extraction.exception.js';
import type { IPublicSurface } from '../interfaces/i-public-surface.js';
import type { ISurfacePositionsFile } from '../interfaces/i-surface-positions-file.js';
import type { ISurfaceSymbol } from '../interfaces/i-surface-symbol.js';

/** The separator that joins a namespace or a type to a declaration it holds (`Acme.Pet.Meta`). */
const containerSeparator = '.';

/** Every position a sidecar entry may hold. */
const knownPositions: readonly string[] = Object.values(ModelWireUse);

/**
 * Tells whether a parsed sidecar is a JSON object whose every value is a position.
 *
 * @param parsed - the sidecar as `JSON.parse` read it.
 * @returns whether it is an object of `request`, `response` or `both`.
 */
function isSurfacePositionsFile(parsed: object | null): parsed is ISurfacePositionsFile {
  return (
    parsed !== null &&
    !Array.isArray(parsed) &&
    Object.values(parsed).every(
      (position) => typeof position === 'string' && knownPositions.includes(position),
    )
  );
}

/**
 * Reads the writer's surface-positions sidecar of an SDK, when it has one.
 *
 * @param sdkDirectory - the SDK's root directory.
 * @returns each recorded path's position; empty for an SDK with no sidecar (a Stainless-generated
 *   baseline, an SDK written before 0.1.5).
 * @throws SurfaceExtractionException when the sidecar is not a JSON object of known positions.
 */
async function readPositions(sdkDirectory: string): Promise<ReadonlyMap<string, ModelWireUse>> {
  const filePath = join(sdkDirectory, surfacePositionsFilePath);
  const text = await readFile(filePath, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') {
      return null;
    }
    throw error;
  });
  if (text === null) {
    return new Map();
  }
  // `JSON.parse` returns `any`: what it read is a JSON value, checked by the guard below.
  const parsed = JSON.parse(text) as object | null;
  if (!isSurfacePositionsFile(parsed)) {
    throw new SurfaceExtractionException(
      `The surface positions of ${sdkDirectory} are not a JSON object of request, response or both: ${filePath}.`,
      [sdkDirectory, filePath],
    );
  }
  return new Map(Object.entries(parsed));
}

/**
 * Finds the position of the nearest declaration whose namespace holds a path: `Acme.Pet.Meta` takes
 * `Acme.Pet`'s.
 *
 * @param path - the symbol's path.
 * @param positions - the recorded positions.
 * @returns the position, or `null` when no enclosing path is recorded.
 */
function findEnclosingPosition(
  path: string,
  positions: ReadonlyMap<string, ModelWireUse>,
): ModelWireUse | null {
  const segments = path.split('#')[0]?.split(containerSeparator) ?? [];
  for (let length = segments.length - 1; length > 0; length -= 1) {
    const position = positions.get(segments.slice(0, length).join(containerSeparator));
    if (position !== undefined) {
      return position;
    }
  }
  return null;
}

/**
 * Gives one symbol its position: its own entry, else its owner's, else its enclosing declaration's.
 *
 * @param symbol - the symbol.
 * @param positions - the recorded positions.
 * @returns the symbol with its position.
 */
function placeSymbol(
  symbol: ISurfaceSymbol,
  positions: ReadonlyMap<string, ModelWireUse>,
): ISurfaceSymbol {
  const ownerPosition = symbol.owner === null ? undefined : positions.get(symbol.owner.path);
  return {
    ...symbol,
    position:
      positions.get(symbol.path) ??
      ownerPosition ??
      findEnclosingPosition(symbol.owner?.path ?? symbol.path, positions),
  };
}

/**
 * Gives every symbol of a surface the position its writer recorded (F41, design 3 §10.2), so the
 * shared breaking policy judges a change by the side of the wire it is on. Every reader calls it on
 * the surface it read.
 *
 * @remarks
 * The writer records each data declaration; a member takes its owner's position and a nested
 * declaration (`Acme.Pet.Meta`) its enclosing declaration's, so the sidecar lists declarations only.
 * A symbol with none of these keeps `null`.
 *
 * @param surface - the surface as the reader read it.
 * @param sdkDirectory - the SDK's root directory, which holds the sidecar.
 * @returns the surface with every symbol's `position` set.
 * @throws SurfaceExtractionException when the sidecar is malformed.
 */
export async function applySurfacePositions(
  surface: IPublicSurface,
  sdkDirectory: string,
): Promise<IPublicSurface> {
  const positions = await readPositions(sdkDirectory);
  return {
    ...surface,
    symbols: surface.symbols.map((symbol) => placeSymbol(symbol, positions)),
  };
}
