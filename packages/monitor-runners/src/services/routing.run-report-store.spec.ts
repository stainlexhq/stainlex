import type { IRunReportStore } from '@stainlex/monitor';
import { describe, expect, it } from 'vitest';

import { RoutingRunReportStore } from './routing.run-report-store.js';

/** A store that records the paths it was asked for. */
class RecordingReportStore implements IRunReportStore {
  readonly paths: string[] = [];

  write(path: string, _chunks: Iterable<string>): Promise<void> {
    this.paths.push(path);
    return Promise.resolve();
  }

  prune(directory: string, _kept: number): Promise<void> {
    this.paths.push(directory);
    return Promise.resolve();
  }
}

describe('RoutingRunReportStore (F48, M16 task 1040)', () => {
  it('routes a gs:// path to Cloud Storage, an s3:// path to S3 and a file path to disk', async () => {
    const cloud = new RecordingReportStore();
    const s3 = new RecordingReportStore();
    const disk = new RecordingReportStore();
    const store = new RoutingRunReportStore(cloud, s3, disk);

    await store.write('gs://bucket/reports/a.html', ['x']);
    await store.prune('gs://bucket/reports', 20);
    await store.write('s3://bucket/dashboard/index.html', ['x']);
    await store.prune('s3://bucket/reports', 20);
    await store.write('/var/reports/a.html', ['x']);
    await store.prune('/var/reports', 20);

    expect(cloud.paths).toEqual(['gs://bucket/reports/a.html', 'gs://bucket/reports']);
    expect(s3.paths).toEqual(['s3://bucket/dashboard/index.html', 's3://bucket/reports']);
    expect(disk.paths).toEqual(['/var/reports/a.html', '/var/reports']);
  });
});
