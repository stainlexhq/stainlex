import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { targetDependencies } from '@stainlex/config';
import { afterAll, describe, expect, it, vi } from 'vitest';

import type { IIntegrationClone } from '../interfaces/i-integration-clone.js';
import { DependencyTargetService } from './dependency-target.service.js';
import { DependencyTreeService } from './dependency-tree.service.js';

const scratchRoot = mkdtempSync(join(tmpdir(), 'stainlex-dependency-tree-'));
const generatedTree = join(scratchRoot, 'go');
const integratedTree = `${generatedTree}-integrated`;
// The archive is stubbed, so both trees are there from the start. An empty Go folder is refused.
for (const tree of [generatedTree, integratedTree]) {
  mkdirSync(tree);
  writeFileSync(join(tree, 'go.mod'), 'module acme\n');
}

/** The Go SDK's clone in a run. */
const goClone: IIntegrationClone = {
  target: 'go',
  outputPath: '/work/go',
  scratchPath: generatedTree,
  productionRepo: 'acme/acme-go',
  keepFiles: [],
  integratedBranch: 'next',
  configBranch: null,
};

/** The service over a repository whose integrated branch lacks some generated commits. */
function createService(commits: readonly string[]): {
  service: DependencyTreeService;
  archiveRevision: ReturnType<typeof vi.fn>;
  listQueue: ReturnType<typeof vi.fn>;
} {
  const archiveRevision = vi.fn(() => Promise.resolve());
  const listQueue = vi.fn(() => Promise.resolve({ base: 'b0', commits }));
  return {
    service: new DependencyTreeService(
      new DependencyTargetService(targetDependencies),
      { archiveRevision },
      { listQueue },
    ),
    archiveRevision,
    listQueue,
  };
}

describe('the tree a dependent target is checked against (ruling R82)', () => {
  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  it("is the integrated branch's, which holds the customer's own code", async () => {
    const { service, archiveRevision } = createService([]);

    expect((await service.createPathResolver('cli', [goClone]))('go')).toBe(integratedTree);
    expect(archiveRevision).toHaveBeenCalledExactlyOnceWith(
      '/work/go',
      'refs/heads/next',
      integratedTree,
    );
  });

  it("is this run's own output while a conflict review holds a generated commit back", async () => {
    const { service, archiveRevision } = createService(['c1']);

    expect((await service.createPathResolver('cli', [goClone]))('go')).toBe(generatedTree);
    expect(archiveRevision).not.toHaveBeenCalled();
  });

  it("is the config branch's own under --config-branch", async () => {
    const { service, archiveRevision, listQueue } = createService([]);

    await service.createPathResolver('cli', [
      {
        ...goClone,
        configBranch: {
          codegenBranch: 'codegen/x',
          integratedBranch: 'integrated/x',
          configBranch: 'x',
        },
      },
    ]);

    expect(listQueue).toHaveBeenCalledWith('/work/go', 'integrated/x', 'codegen/x');
    expect(archiveRevision).toHaveBeenCalledWith(
      '/work/go',
      'refs/heads/integrated/x',
      integratedTree,
    );
  });

  it('prepares nothing for a target that is built on no other', async () => {
    const { service, listQueue } = createService([]);

    await service.createPathResolver('go', [goClone]);

    expect(listQueue).not.toHaveBeenCalled();
  });
});
