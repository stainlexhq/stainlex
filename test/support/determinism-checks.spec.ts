import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  parseDeterminismManifest,
  requireExpectedFixtures,
  requireWrittenOutputPath,
} from './determinism-checks.mts';
import { listDeterminismFixtures } from './determinism-fixtures.mts';
import type { IChildOutcome } from './interfaces/i-determinism-manifest.ts';

const written = { target: 'typescript', outputPath: 'out/typescript', fileCount: 3 };

function outcome(overrides: Partial<IChildOutcome>): IChildOutcome {
  return {
    status: 0,
    signal: null,
    errorMessage: null,
    stdout: JSON.stringify({ error: null, writtenTargets: [written], failedTargets: [] }),
    stderr: '',
    ...overrides,
  };
}

function reportOutcome(report: object, status = 0): IChildOutcome {
  return outcome({ status, stdout: JSON.stringify(report) });
}

describe('requireWrittenOutputPath', () => {
  it('returns the output path of the one written target', () => {
    expect(requireWrittenOutputPath('basic', ['typescript'], outcome({}))).toBe('out/typescript');
  });

  it('returns the last target of a run that needs another one (the CLI and its Go SDK)', () => {
    const both = reportOutcome({
      error: null,
      writtenTargets: [
        { ...written, target: 'go', outputPath: 'out/go' },
        { ...written, target: 'cli', outputPath: 'out/cli' },
      ],
      failedTargets: [],
    });
    expect(requireWrittenOutputPath('cli', ['go', 'cli'], both)).toBe('out/cli');
    expect(() => requireWrittenOutputPath('cli', ['go', 'cli'], outcome({}))).toThrow(
      'expected go, cli written',
    );
  });

  it('accepts a non-zero exit when the SDK was written (readme reports errors yet writes)', () => {
    expect(requireWrittenOutputPath('readme', ['typescript'], outcome({ status: 1 }))).toBe(
      'out/typescript',
    );
  });

  it('fails readably on a timeout instead of printing "nullnull"', () => {
    const run = outcome({ status: null, errorMessage: 'spawnSync node ETIMEDOUT', stdout: '' });
    expect(() => requireWrittenOutputPath('basic', ['typescript'], run)).toThrow(
      'basic: the CLI did not finish: spawnSync node ETIMEDOUT',
    );
  });

  it('fails when a signal ended the CLI', () => {
    const run = outcome({ status: null, signal: 'SIGTERM', stdout: '' });
    expect(() => requireWrittenOutputPath('basic', ['typescript'], run)).toThrow(
      'ended by SIGTERM',
    );
  });

  it('fails when the CLI printed no JSON', () => {
    expect(() =>
      requireWrittenOutputPath('basic', ['typescript'], outcome({ stdout: 'boom', status: 2 })),
    ).toThrow('basic: no JSON result (exit 2)');
  });

  it('fails when the report carries a run-ending error', () => {
    const run = reportOutcome({
      error: { code: 'X' },
      writtenTargets: [written],
      failedTargets: [],
    });
    expect(() => requireWrittenOutputPath('basic', ['typescript'], run)).toThrow(
      'the run ended with an error',
    );
  });

  it('fails when no target, or more than one, was written', () => {
    const none = reportOutcome({ error: null, writtenTargets: [], failedTargets: [] });
    const two = reportOutcome({
      error: null,
      writtenTargets: [written, written],
      failedTargets: [],
    });
    expect(() => requireWrittenOutputPath('basic', ['typescript'], none)).toThrow(
      'expected typescript written',
    );
    expect(() => requireWrittenOutputPath('basic', ['typescript'], two)).toThrow(
      'expected typescript written',
    );
  });

  it('fails when any target failed, even if one was written', () => {
    const run = reportOutcome({
      error: null,
      writtenTargets: [written],
      failedTargets: ['python'],
    });
    expect(() => requireWrittenOutputPath('basic', ['typescript'], run)).toThrow('failed=python');
  });
});

describe('requireExpectedFixtures', () => {
  const fixed = [
    'acme/m0',
    'acme/m1',
    'readme',
    'endpoints-30',
    'determinism/python',
    'determinism/go',
    'cli-acceptance',
    'init/petstore-swagger2',
    'postman/petstore-swagger2',
    'docs/petstore-v3',
    'openapi/petstore-v3',
    'mcp/petstore-v3',
  ];

  it('accepts the fixed list plus a conformance fixture', () => {
    expect(() => requireExpectedFixtures([...fixed, 'conformance/basic'])).not.toThrow();
  });

  it('fails when a fixed fixture is missing', () => {
    expect(() => requireExpectedFixtures(['acme/m0', 'conformance/basic'])).toThrow(
      'missing: acme/m1, readme, endpoints-30, determinism/python, determinism/go, cli-acceptance, init/petstore-swagger2, postman/petstore-swagger2, docs/petstore-v3, openapi/petstore-v3, mcp/petstore-v3',
    );
  });

  it('fails on an empty conformance glob', () => {
    expect(() => requireExpectedFixtures(fixed)).toThrow('No conformance fixtures');
  });
});

describe('the docs and MCP fixtures of the determinism list (M20 task 1563, M9 task 764)', () => {
  it('builds the docs ones as a site and as published specs and the MCP ones as an SDK, with the spec each is over', () => {
    const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
    const fixtures = listDeterminismFixtures(repositoryRoot).filter(
      ({ specDirectory }) => specDirectory !== undefined,
    );

    expect(fixtures.map(({ name, target }) => [name, target])).toEqual([
      ['docs/petstore-v3', 'docs'],
      ['docs/spotify', 'docs'],
      ['docs/honcho', 'docs'],
      ['openapi/petstore-v3', 'openapi'],
      ['openapi/spotify', 'openapi'],
      ['openapi/honcho', 'openapi'],
      ['mcp/petstore-v3', 'typescript'],
      ['mcp/spotify', 'typescript'],
      ['mcp/spotify-full', 'typescript'],
      ['mcp/honcho', 'typescript'],
    ]);
  });
});

describe('parseDeterminismManifest', () => {
  const valid = JSON.stringify({ fixtures: { a: { treeHash: 't', files: { 'x.ts': 'h' } } } });

  it('returns a well-formed manifest', () => {
    expect(parseDeterminismManifest('m.json', valid).fixtures.a?.treeHash).toBe('t');
  });

  it.each([
    ['not JSON', '{'],
    ['no fixtures', '{}'],
    ['fixtures not an object', '{"fixtures":1}'],
    ['a fixture without files', '{"fixtures":{"a":{"treeHash":"t"}}}'],
    ['a non-string digest', '{"fixtures":{"a":{"treeHash":"t","files":{"x":1}}}}'],
  ])('rejects %s with the file name in the message', (_name, text) => {
    expect(() => parseDeterminismManifest('m.json', text)).toThrow(/^m\.json: /);
  });
});

describe('hash-build-output --cli', () => {
  /**
   * A stand-in CLI: for every command it writes `out/marker.txt` (and `postman/marker.txt`, where
   * `postman generate` writes) in the working directory and prints the JSON report of the targets it
   * was asked for, so the tool hashes exactly what this bin produced.
   */
  const fakeCliSource = `import { mkdirSync, writeFileSync } from 'node:fs';
mkdirSync('out', { recursive: true });
writeFileSync('out/marker.txt', 'written by the given cli');
mkdirSync('postman', { recursive: true });
writeFileSync('postman/marker.txt', 'written by the given cli');
const targets = process.argv.filter((_, index) => process.argv[index - 1] === '--target');
const writtenTargets = targets.map((target) => ({ target, outputPath: 'out', fileCount: 1 }));
console.log(JSON.stringify({ error: null, writtenTargets, failedTargets: [] }));
`;

  it('builds the fixtures with the CLI it is given', () => {
    const scratch = mkdtempSync(join(tmpdir(), 'stainlex-hash-cli-spec-'));
    try {
      const cliPath = join(scratch, 'fake-main.mjs');
      writeFileSync(cliPath, fakeCliSource);
      const outDirectory = join(scratch, 'manifests');
      mkdirSync(outDirectory);
      const tool = fileURLToPath(new URL('../../tools/hash-build-output.mjs', import.meta.url));
      const run = spawnSync(
        process.execPath,
        [tool, '--cli', cliPath, '--out', outDirectory, '--os', 'spec'],
        { encoding: 'utf8', timeout: 240_000 },
      );
      expect(run.status, `${run.stdout}${run.stderr}`).toBe(0);
      const manifest = parseDeterminismManifest(
        'determinism-spec.json',
        readFileSync(join(outDirectory, 'determinism-spec.json'), 'utf8'),
      );
      const readme = manifest.fixtures.readme;
      expect(Object.keys(readme?.files ?? {})).toEqual(['marker.txt']);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }, 300_000);
});
