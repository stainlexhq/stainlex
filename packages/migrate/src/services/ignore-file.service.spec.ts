import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
} from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import { IgnoreFileService } from './ignore-file.service.js';

const service = new IgnoreFileService();

const trackedFiles = [
  'README.md',
  'docs/guide.md',
  'src/client.ts',
  'src/custom/helpers.ts',
  'src/custom/retry.ts',
  'src/lib/extra.ts',
  'tests/custom.test.ts',
];

/** Reads `.fernignore` text against the tracked files above. */
function keepFilesOf(text: string): {
  keepFiles: readonly string[];
  collector: DiagnosticCollector;
} {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const keepFiles = service.toKeepFiles(
    { text, filePath: '/repo/.fernignore', trackedFiles },
    collector,
  );
  return { keepFiles, collector };
}

describe('IgnoreFileService', () => {
  it('carries path lines, skipping comments and blanks, once each', () => {
    const { keepFiles, collector } = keepFilesOf(
      [
        '# Specify files that should not be modified by Fern',
        '',
        'src/lib/',
        '/README.md',
        'src/lib',
        '\\#odd',
      ].join('\n'),
    );

    expect(keepFiles).toEqual(['src/lib', 'README.md', '#odd']);
    expect(collector.list()).toEqual([]);
  });

  it('expands a glob against the tracked files, keeping a matching directory whole, with a Warning', () => {
    const { keepFiles, collector } = keepFilesOf('src/cust*\n*.md\n');
    const findings = collector.list();

    expect(keepFiles).toEqual(['src/custom', 'README.md', 'docs/guide.md']);
    expect(findings.map(({ code, severity }) => [code, severity])).toEqual([
      ['Import/PartialMapping', DiagnosticSeverity.warning],
      ['Import/PartialMapping', DiagnosticSeverity.warning],
    ]);
    expect(findings[0]?.message).toContain('.fernignore line 1');
    expect(findings[0]?.message).toContain('a file added later that matches is not kept');
  });

  it('reports a glob that matches nothing as Import/PartialMapping and keeps nothing for it', () => {
    const { keepFiles, collector } = keepFilesOf('generated/**/*.py\n');

    expect(keepFiles).toEqual([]);
    expect(collector.list()[0]?.message).toContain('matches no tracked file');
  });

  it('reports a negation line and does not carry it', () => {
    const { keepFiles, collector } = keepFilesOf('src/custom\n!src/custom/retry.ts\n');
    const [finding] = collector.list();

    expect(keepFiles).toEqual(['src/custom']);
    expect(finding?.code).toBe('Import/PartialMapping');
    expect(finding?.location.config).toEqual(
      expect.objectContaining({ file: '/repo/.fernignore', line: 2 }),
    );
    expect(finding?.message).toContain('keep_files has no exclusion');
  });
});
