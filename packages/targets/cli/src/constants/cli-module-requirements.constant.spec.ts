import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { parsePins } from '../../../../../tools/lib/seed-cache.mjs';
import { cliModuleRequirements } from './cli-module-requirements.constant.js';
import { cliModuleSums } from './cli-module-sums.constant.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const runtimeDirectory = fileURLToPath(new URL('../../runtime/', import.meta.url));

/**
 * Reads the third-party import paths of every Go file of the CLI runtime that ships: an import whose first
 * element has a dot (a module host), other than the runtime's own module placeholder.
 *
 * @returns the import paths, each once, sorted; none before the runtime directory exists.
 */
function readRuntimeImports(): string[] {
  if (!existsSync(runtimeDirectory)) {
    return [];
  }
  const goFiles = readdirSync(runtimeDirectory, { recursive: true, withFileTypes: true }).filter(
    (entry) => entry.isFile() && entry.name.endsWith('.go') && !entry.name.endsWith('_test.go'),
  );
  const imports = new Set<string>();
  for (const entry of goFiles) {
    const source = readFileSync(join(entry.parentPath, entry.name), 'utf8');
    for (const [, importPath] of source.matchAll(/^\s*(?:[\w.]+\s+)?"([^"\s]+)"$/gmu)) {
      const host = importPath?.split('/')[0] ?? '';
      if (importPath !== undefined && host.includes('.') && host !== 'stainlex.invalid') {
        imports.add(importPath);
      }
    }
  }
  return [...imports].sort();
}

describe('cliModuleRequirements', () => {
  it('pins every module the runtime imports', () => {
    const imports = readRuntimeImports();
    const direct = cliModuleRequirements.filter(({ isIndirect }) => !isIndirect);

    for (const importPath of imports) {
      const owner = direct.find(
        ({ path }) => importPath === path || importPath.startsWith(`${path}/`),
      );
      expect(owner, `${importPath} has a direct requirement`).toBeDefined();
    }
  });

  it('requires no library that questions the terminal when a program starts (R55)', () => {
    expect(
      cliModuleRequirements.filter(({ path }) => /bubble|lipgloss|termenv/u.test(path)),
    ).toEqual([]);
  });

  it('seeds every requirement in the offline module cache', () => {
    const seeded = parsePins(
      readFileSync(join(repositoryRoot, 'tools/seeds/go-modules.txt'), 'utf8'),
    );

    for (const { path, version } of cliModuleRequirements) {
      expect(seeded, `${path}@${version}`).toContain(`${path}@${version}`);
    }
  });

  it('requires none of the hand-only dependencies or a hosted Stainless module', () => {
    expect(
      cliModuleRequirements.filter(({ path }) =>
        /glamour|charmbracelet\/huh|aurora|pkg\/browser|golang\.org\/x\/mod|stainless-api/u.test(
          path,
        ),
      ),
    ).toEqual([]);
  });
});

describe('cliModuleSums', () => {
  it('has an h1 and a go.mod line for every requirement', () => {
    for (const { path, version } of cliModuleRequirements) {
      const sum = cliModuleSums.find((entry) => entry.path === path && entry.version === version);

      expect(sum?.sourceHash, `${path}@${version} source hash`).toMatch(/^h1:[A-Za-z0-9+/]{43}=$/u);
      expect(sum?.goModHash, `${path}@${version} go.mod hash`).toMatch(/^h1:[A-Za-z0-9+/]{43}=$/u);
    }
  });

  it('lists each module version once, grouped by path', () => {
    const keys = cliModuleSums.map(({ path, version }) => `${path} ${version}`);
    const paths = cliModuleSums.map(({ path }) => path);

    expect(new Set(keys).size).toBe(keys.length);
    expect(paths).toEqual([...paths].sort());
  });
});
