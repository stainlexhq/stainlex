import { describe, expect, it } from 'vitest';

import { goModuleRequirements, goModuleSums } from './go-module-requirements.constant.js';

describe('goModuleSums', () => {
  it('has an h1 and a go.mod line for every requirement', () => {
    for (const { path, version } of goModuleRequirements) {
      const sum = goModuleSums.find((entry) => entry.path === path && entry.version === version);

      expect(sum?.sourceHash, `${path}@${version} source hash`).toMatch(/^h1:[A-Za-z0-9+/]{43}=$/u);
      expect(sum?.goModHash, `${path}@${version} go.mod hash`).toMatch(/^h1:[A-Za-z0-9+/]{43}=$/u);
    }
  });

  it('lists each module version once, sorted by path then version', () => {
    const keys = goModuleSums.map(({ path, version }) => `${path} ${version}`);

    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual([...keys].sort());
  });
});
