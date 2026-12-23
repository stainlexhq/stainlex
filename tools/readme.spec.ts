import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const repositoryRoot = join(import.meta.dirname, '..');
const readme = readFileSync(join(repositoryRoot, 'README.md'), 'utf8');

/** The README up to its Contributing section, which is where working on stainlex itself belongs. */
const userFacingReadme = readme.slice(0, readme.indexOf('\n## Contributing'));

describe('the repository README (R6)', () => {
  it('names no build-from-source install in the README', () => {
    expect(userFacingReadme).not.toMatch(/not published to npm/iu);
    expect(userFacingReadme).not.toContain('git clone');
    expect(userFacingReadme).not.toContain('pnpm install');
    expect(userFacingReadme).not.toContain('apps/cli/dist/main.js');
  });

  it('installs from npm and runs the published monitor image', () => {
    expect(userFacingReadme).toContain('npm i -g @stainlex/cli');
    expect(userFacingReadme).toContain('npx @stainlex/cli');
    expect(userFacingReadme).toContain('ghcr.io/stainlexhq/stainlex-monitor:latest');
  });
});
