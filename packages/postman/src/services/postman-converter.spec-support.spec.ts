import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { computePinnedSetupKey } from './postman-converter-marker.function.js';
import { postmanSeedCommand, requireSeeded } from './postman-converter.spec-support.js';

describe('requireSeeded', () => {
  let root = '';
  let pinned = '';
  const lock = '{"lockfileVersion":3}';

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-postman-support-'));
    pinned = mkdtempSync(join(tmpdir(), 'stainlex-postman-pinned-'));
    writeFileSync(join(pinned, 'package-lock.json'), lock);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
    rmSync(pinned, { recursive: true, force: true });
  });

  it('fails naming the seed command when nothing is seeded', () => {
    expect(() => requireSeeded(root, pinned)).toThrow(postmanSeedCommand);
    expect(postmanSeedCommand).toBe('pnpm seed:postman');
  });

  it('fails naming the seed command when the marker holds another key', () => {
    const directory = join(root, '.cache', 'postman-converter');
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, '.seed-key'), 'f'.repeat(64));
    expect(() => requireSeeded(root, pinned)).toThrow(postmanSeedCommand);
  });

  it('returns the directory when the marker holds the SHA-256 of the lock', () => {
    const directory = join(root, '.cache', 'postman-converter');
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, '.seed-key'), computePinnedSetupKey(pinned));
    expect(requireSeeded(root, pinned)).toBe(directory);
  });
});
