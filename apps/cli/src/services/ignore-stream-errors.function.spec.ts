import { PassThrough } from 'node:stream';

import { describe, expect, it, vi } from 'vitest';

import type { DiffReportService } from '@stainlex/core';
import type { DiagnosticJsonService } from '@stainlex/diagnostics';

import { processOutputStreams } from '../constants/process-output-streams.constant.js';
import { DiagnosticsReporterService } from './diagnostics-reporter.service.js';

/** The CLI's output when nobody can read it any more. */
describe('ignoreStreamErrors', () => {
  it('ignores a closed pipe on stdout and a closed terminal on both streams, and nothing else', () => {
    const streams = { stdout: new PassThrough(), stderr: new PassThrough() };
    vi.spyOn(process, 'stdout', 'get').mockReturnValue(
      streams.stdout as unknown as typeof process.stdout,
    );
    vi.spyOn(process, 'stderr', 'get').mockReturnValue(
      streams.stderr as unknown as typeof process.stderr,
    );
    new DiagnosticsReporterService(
      {} as DiagnosticJsonService,
      {} as DiffReportService,
      processOutputStreams,
    ).ignoreClosedReader();
    vi.restoreAllMocks();
    const fail = (stream: PassThrough, code: string) => (): void => {
      stream.emit('error', Object.assign(new Error(code), { code }));
    };

    expect(fail(streams.stdout, 'EPIPE')).not.toThrow();
    expect(fail(streams.stdout, 'EIO')).not.toThrow();
    expect(fail(streams.stderr, 'EIO')).not.toThrow();
    expect(fail(streams.stdout, 'ENOSPC')).toThrow('ENOSPC');
    expect(fail(streams.stderr, 'EPIPE')).toThrow('EPIPE');
  });
});
