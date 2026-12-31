import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { isMap, isSeq, parse, parseDocument } from 'yaml';

import type {
  ICiShard,
  ICiShardFilters,
  IWorkflowTriggers,
} from './interfaces/ci-workflow.interface.ts';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));

/** The e2e spec files, as `vitest run --project e2e <filter>` sees them. */
const e2eFiles = readdirSync(join(repositoryRoot, 'test/e2e')).filter((name) =>
  name.endsWith('.spec.ts'),
);

const ciText = readFileSync(join(repositoryRoot, '.github/workflows/ci.yml'), 'utf8');

/** Reads the e2e job's shard matrix, narrowing each YAML node rather than casting the parse result. */
const shardNode = parseDocument(ciText).getIn(['jobs', 'e2e', 'strategy', 'matrix', 'shard'], true);
if (!isSeq(shardNode)) {
  throw new Error('ci.yml has no jobs.e2e.strategy.matrix.shard list.');
}
const ciShards: ICiShard[] = shardNode.items.filter(isMap).map((item) => ({
  name: String(item.get('name')),
  files: String(item.get('files')),
}));
const shards: ICiShardFilters[] = ciShards.map(({ name, files }) => ({
  name,
  filters: files.split(/\s+/u).filter((filter) => filter !== ''),
}));

describe('the CI e2e shards', () => {
  it('put every e2e spec file in exactly one shard (a filter selects a file by substring)', () => {
    const shardsByFile = e2eFiles.map((file) => ({
      file,
      shards: shards
        .filter(({ filters }) => filters.some((filter) => file.includes(filter)))
        .map(({ name }) => name),
    }));

    expect(shardsByFile.filter(({ shards: owners }) => owners.length !== 1)).toEqual([]);
  });

  it('name no filter that selects nothing', () => {
    const staleFilters = shards.flatMap(({ name, filters }) =>
      filters
        .filter((filter) => !e2eFiles.some((file) => file.includes(filter)))
        .map((filter) => `${name}: ${filter}`),
    );

    expect(staleFilters).toEqual([]);
  });

  it('hold the image of the status page to its 256 MB (F50, task 1810)', () => {
    const { steps = [] } = (parse(ciText) as IWorkflowTriggers).jobs.e2e ?? {};
    const buildAt = steps.findIndex(({ run }) =>
      (run ?? '').includes('docker build --tag stainlex-status:e2e'),
    );
    const runAt = steps.findIndex(({ name }) => name === 'Run e2e specs');

    expect(buildAt).toBeGreaterThan(-1);
    expect(runAt).toBeGreaterThan(buildAt);
    expect(steps[runAt]?.env.F50_STATUS_IMAGE).toContain("'stainlex-status:e2e'");
    expect(steps[runAt]?.env.F50_STATUS_MEMORY).toBe('256m');
  });
});
