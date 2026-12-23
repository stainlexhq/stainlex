import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ModelWireUse } from '@stainlex/sdk-model';
import { surfacePositionsFilePath } from '@stainlex/writer-kit';
import { afterEach, describe, expect, it } from 'vitest';

import { SurfaceSymbolKind } from '../enums/surface-symbol-kind.enum.js';
import { SurfaceExtractionException } from '../exceptions/surface-extraction.exception.js';
import type { IPublicSurface } from '../interfaces/i-public-surface.js';
import type { ISurfaceOwner } from '../interfaces/i-surface-owner.js';
import type { ISurfaceSymbol } from '../interfaces/i-surface-symbol.js';
import { applySurfacePositions } from './surface-positions.js';

const directories: string[] = [];

/**
 * Makes an SDK directory holding a sidecar.
 *
 * @param sidecar - the sidecar's text, or `null` for none.
 * @returns the directory.
 */
function makeSdkDirectory(sidecar: string | null): string {
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-positions-'));
  directories.push(directory);
  if (sidecar !== null) {
    mkdirSync(join(directory, '.stainlex'));
    writeFileSync(join(directory, surfacePositionsFilePath), sidecar);
  }
  return directory;
}

/**
 * Builds a symbol with no position.
 *
 * @param path - its path.
 * @param owner - its owner.
 * @returns the symbol.
 */
function buildSymbol(path: string, owner: ISurfaceOwner | null): ISurfaceSymbol {
  return {
    path,
    kind: owner === null ? SurfaceSymbolKind.interface : SurfaceSymbolKind.property,
    typeText: '',
    isOptional: false,
    isNullable: false,
    parameters: [],
    returnTypeText: null,
    isTypeOnly: false,
    isProtected: false,
    owner,
    position: null,
  };
}

const surface: IPublicSurface = {
  target: 'typescript',
  symbols: [
    buildSymbol('Acme', null),
    buildSymbol('Acme.Pet', null),
    buildSymbol('Acme.Pet#owner', { declaration: 'pets:Pet', path: 'Acme.Pet' }),
    buildSymbol('Acme.Pet.Meta', null),
    buildSymbol('Acme.Pet.Meta#colour', { declaration: 'pets:Meta', path: 'Acme.Pet.Meta' }),
    buildSymbol('Acme.PetParam', null),
  ],
};

afterEach(() => {
  directories.splice(0).forEach((directory) => {
    rmSync(directory, { recursive: true, force: true });
  });
});

describe('applySurfacePositions', () => {
  it('gives a symbol its own entry, else its owner’s, else its enclosing declaration’s', async () => {
    const directory = makeSdkDirectory('{ "Acme.Pet": "response", "Acme.PetParam": "request" }');

    const placed = await applySurfacePositions(surface, directory);

    expect(placed.symbols.map(({ path, position }) => [path, position])).toEqual([
      ['Acme', null],
      ['Acme.Pet', ModelWireUse.response],
      ['Acme.Pet#owner', ModelWireUse.response],
      ['Acme.Pet.Meta', ModelWireUse.response],
      ['Acme.Pet.Meta#colour', ModelWireUse.response],
      ['Acme.PetParam', ModelWireUse.request],
    ]);
  });

  it('leaves every position null for an SDK with no sidecar', async () => {
    const placed = await applySurfacePositions(surface, makeSdkDirectory(null));

    expect(placed.symbols.every(({ position }) => position === null)).toBe(true);
  });

  it('refuses a sidecar with an unknown position', async () => {
    const directory = makeSdkDirectory('{ "Acme.Pet": "sideways" }');

    await expect(applySurfacePositions(surface, directory)).rejects.toThrow(
      SurfaceExtractionException,
    );
  });
});
