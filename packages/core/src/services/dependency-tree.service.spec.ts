import { describe, expect, it, vi } from 'vitest';

import type { IIntegrationClone } from '../interfaces/i-integration-clone.js';
import { DependencyTreeService } from './dependency-tree.service.js';

/** The Go SDK's clone in a run. */
const goClone: IIntegrationClone = {
  target: 'go',
  outputPath: '/work/go',
  scratchPath: '/scratch/go',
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
    service: new DependencyTreeService({ archiveRevision }, { listQueue }),
    archiveRevision,
    listQueue,
  };
}

describe('the tree a dependent target is checked against (ruling R82)', () => {
  it("is the integrated branch's, which holds the customer's own code", async () => {
    const { service, archiveRevision } = createService([]);

    expect(await service.resolveCheckedTree(goClone)).toBe('/scratch/go-integrated');
    expect(archiveRevision).toHaveBeenCalledExactlyOnceWith(
      '/work/go',
      'refs/heads/next',
      '/scratch/go-integrated',
    );
  });

  it("is this run's own output while a conflict review holds a generated commit back", async () => {
    const { service, archiveRevision } = createService(['c1']);

    expect(await service.resolveCheckedTree(goClone)).toBe('/scratch/go');
    expect(archiveRevision).not.toHaveBeenCalled();
  });

  it("is the config branch's own under --config-branch", async () => {
    const { service, archiveRevision, listQueue } = createService([]);

    await service.resolveCheckedTree({
      ...goClone,
      configBranch: {
        codegenBranch: 'codegen/x',
        integratedBranch: 'integrated/x',
        configBranch: 'x',
      },
    });

    expect(listQueue).toHaveBeenCalledWith('/work/go', 'integrated/x', 'codegen/x');
    expect(archiveRevision).toHaveBeenCalledWith(
      '/work/go',
      'refs/heads/integrated/x',
      '/scratch/go-integrated',
    );
  });
});
