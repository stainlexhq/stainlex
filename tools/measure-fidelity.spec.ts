import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  classifyFile,
  formatFidelityTable,
  measureFidelity,
  readSdkFiles,
} from './measure-fidelity.mjs';

const fixtureRoot = fileURLToPath(new URL('./fixtures/fidelity/', import.meta.url));

describe('tools/measure-fidelity.mjs (M18 task 1371, design 3 §12)', () => {
  const report = measureFidelity(
    'python',
    readSdkFiles(`${fixtureRoot}generated`),
    readSdkFiles(`${fixtureRoot}reference`),
  );

  it('counts an identical generated API file as identical in files and lines', () => {
    expect(report.generatedApi).toEqual({
      referenceFiles: 1,
      generatedFiles: 1,
      pairedFiles: 1,
      identicalFiles: 1,
      referenceLines: 2,
      generatedLines: 2,
      identicalLines: 2,
    });
  });

  it('counts the lines a differing runtime file shares, and no identical file', () => {
    expect(report.runtime).toEqual({
      referenceFiles: 1,
      generatedFiles: 1,
      pairedFiles: 1,
      identicalFiles: 0,
      referenceLines: 3,
      generatedLines: 4,
      identicalLines: 2,
    });
  });

  it('reports an empty class as zeroes and `n/a`', () => {
    expect(report.scaffolding.referenceFiles).toBe(0);
    expect(formatFidelityTable(report)).toContain(
      '| scaffolding | 0 / 0 (n/a) | 0 / 0 (n/a) | 0 | 0 |',
    );
  });

  it('renders identity over the reference files and lines', () => {
    expect(formatFidelityTable(report)).toContain(
      '| runtime | 0 / 1 (0.0%) | 2 / 3 (66.7%) | 1 | 4 |',
    );
  });

  it('classifies Python files into the three classes', () => {
    expect(classifyFile('python', 'src/demo/resources/a.py')).toBe('generatedApi');
    expect(classifyFile('python', 'src/demo/types/b.py')).toBe('generatedApi');
    expect(classifyFile('python', 'api.md')).toBe('generatedApi');
    expect(classifyFile('python', 'src/demo/_client.py')).toBe('runtime');
    expect(classifyFile('python', 'pyproject.toml')).toBe('scaffolding');
    expect(classifyFile('python', 'scripts/lint')).toBe('scaffolding');
  });

  it('classifies Go files into the three classes', () => {
    expect(classifyFile('go', 'user.go')).toBe('generatedApi');
    expect(classifyFile('go', 'api.md')).toBe('generatedApi');
    expect(classifyFile('go', 'internal/apijson/decoder.go')).toBe('runtime');
    expect(classifyFile('go', 'option/requestoption.go')).toBe('runtime');
    expect(classifyFile('go', 'field.go')).toBe('runtime');
    expect(classifyFile('go', 'user_test.go')).toBe('scaffolding');
    expect(classifyFile('go', 'go.mod')).toBe('scaffolding');
  });
});
