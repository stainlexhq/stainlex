import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
} from '@stainlex/diagnostics';
import { goGoldenToolchainVersion, type IToolchain } from '@stainlex/writer-kit';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { listUnformattedGoFiles } from '../../../../test/support/gofmt-check.mjs';
import { AstMergeVerdict } from '../enums/ast-merge-verdict.enum.js';
import type { IGoMergeOutcome } from '../interfaces/i-go-merge-outcome.js';
import { createAstMergeService, file } from './ast-merge-stub.spec-support.js';
import { GoAstMergeService } from './go-ast-merge.service.js';
import {
  createConflictedModule,
  InheritingProcessRunner,
  InstalledGoToolchain,
} from './go-merge.spec-support.js';

const toolchain = new InstalledGoToolchain();
const runner = new InheritingProcessRunner();
let service: GoAstMergeService;
let checkout: string;
let collector: DiagnosticCollector;

beforeAll(async () => {
  service = await GoAstMergeService.load(createAstMergeService(), toolchain, runner);
});

beforeEach(() => {
  checkout = createConflictedModule();
  collector = new DiagnosticCollector(diagnosticCatalogue);
  runner.requests.length = 0;
  runner.inherited = {};
  runner.reportedGoVersion = null;
});

afterEach(() => {
  rmSync(checkout, { recursive: true, force: true });
});

/**
 * Merges three versions of a Go file with the Go merge, in the spec's checkout.
 *
 * @param versions - the base, ours and theirs.
 * @param path - the file's path in the checkout.
 * @returns the outcome.
 */
function merge(
  versions: readonly [string, string, string],
  path = 'widget/widget.go',
): Promise<IGoMergeOutcome> {
  const [base, ours, theirs] = versions;
  return service.merge(
    { checkout, files: [{ path, target: 'go', base, ours, theirs }] },
    collector,
  );
}

/**
 * Tells whether the merge ran a `go` subcommand.
 *
 * @param subcommand - for example `vet`.
 * @returns whether a request ran it.
 */
function hasRun(subcommand: string): boolean {
  return runner.requests.some(({ args }) => args[0] === subcommand);
}

/**
 * Reads one version of a case of `test/fixtures/ast-merge/go/`.
 *
 * @param name - the case.
 * @param version - `base`, `ours`, `theirs` or `expected`.
 * @returns the file's text.
 */
function readFixture(name: string, version: string): string {
  return readFileSync(
    new URL(`../../../../test/fixtures/ast-merge/go/${name}/${version}`, import.meta.url),
    'utf8',
  );
}

const base = file(
  'package widget',
  '',
  'import (',
  '\t"fmt"',
  ')',
  '',
  '// Client calls the API.',
  'type Client struct{}',
  '',
  '// Get gets.',
  'func (c *Client) Get() string { return fmt.Sprint(1) }',
);

/** The new generated version, with one generated method added. */
const theirsWithList = `${base}\nfunc (c *Client) List() []string { return nil }\n`;

describe('GoAstMergeService: resolving', () => {
  it('resolves, sorts the unioned imports with gofmt, and raises the Note only then', async () => {
    const custom = 'func (c *Client) Env() string { return os.Getenv("X") }';
    const generated = 'func (c *Client) Up() string { return strings.ToUpper("x") }';
    const ours = `${base.replace('\t"fmt"\n', '\t"fmt"\n\t"os"\n')}\n${custom}\n`;
    const theirs = `${base.replace('\t"fmt"\n', '\t"strings"\n\t"fmt"\n')}\n${generated}\n`;
    const outcome = await merge([base, ours, theirs]);
    expect(outcome.verdict).toBe(AstMergeVerdict.resolved);
    const merged = outcome.merged?.get('widget/widget.go') ?? '';
    expect(merged).toBe(
      `${base.replace('\t"fmt"\n', '\t"fmt"\n\t"os"\n\t"strings"\n')}\n${generated}\n\n${custom}\n`,
    );
    const written = mkdtempSync(join(tmpdir(), 'stainlex-go-merge-written-'));
    writeFileSync(join(written, 'widget.go'), merged);
    expect(listUnformattedGoFiles(toolchain, written)).toEqual([]);
    rmSync(written, { recursive: true, force: true });
    expect(collector.list().map(({ code }) => code)).toEqual(['Repo/SemanticMergeApplied']);
  });

  it('lists and vets offline, through an overlay, with the pinned environment', async () => {
    await merge([base, base, theirsWithList]);
    const checks = runner.requests.filter(({ args }) => ['list', 'vet'].includes(args[0] ?? ''));
    expect(checks.map(({ args }) => [args[0], args.at(-1)])).toEqual([
      ['list', './widget'],
      ['vet', './widget'],
    ]);
    expect(checks.every(({ cwd }) => cwd === checkout)).toBe(true);
    expect(checks[1]?.args[1]).toMatch(/^-overlay=.+overlay\.json$/);
    expect(runner.requests.every(({ environment }) => environment.GOFLAGS === '')).toBe(true);
    expect(checks[0]?.environment).toEqual({
      GOPROXY: 'off',
      GONOPROXY: 'none',
      GOTOOLCHAIN: 'local',
      GOWORK: 'off',
      CGO_ENABLED: '0',
      GOFLAGS: '',
      GOENV: 'off',
      GOOS: 'linux',
      GOARCH: 'amd64',
    });
  });

  it.each([
    ['GOFLAGS', { GOFLAGS: '-modfile=missing.mod' }],
    ['GOOS and GOARCH', { GOOS: 'windows', GOARCH: '386' }],
  ])('keeps the pinned verdict under a hostile %s', async (_, inherited) => {
    runner.inherited = inherited;
    const outcome = await merge([base, base, theirsWithList], 'platform/widget_linux.go');
    expect(outcome.verdict).toBe(AstMergeVerdict.resolved);
  });

  it('resolves no files to an empty map, and runs nothing', async () => {
    expect(await service.merge({ checkout, files: [] }, collector)).toEqual({
      verdict: AstMergeVerdict.resolved,
      merged: new Map(),
    });
    expect(runner.requests).toEqual([]);
  });

  it.each([
    ['client-methods', 'client.go'],
    ['struct-fields', 'widget/widget.go'],
  ])('merges the %s fixture, at %s, to its expected text byte for byte', async (name, path) => {
    const versions = (['base', 'ours', 'theirs'] as const).map((version) =>
      readFixture(name, version),
    );
    const [baseVersion = '', ours = '', theirs = ''] = versions;
    const outcome = await merge([baseVersion, ours, theirs], path);
    expect(outcome.merged?.get(path)).toBe(readFixture(name, 'expected'));
  });
});

describe('GoAstMergeService: the build checks', () => {
  it('conflicts, with no Note, when a side deleted an import custom code still uses', async () => {
    const ours = `${base}\nfunc (c *Client) Describe() string { return fmt.Sprint(2) }\n`;
    const theirs = base
      .replace('import (\n\t"fmt"\n)\n\n', '')
      .replace('return fmt.Sprint(1)', 'return "1"');
    expect(await merge([base, ours, theirs])).toEqual({
      verdict: AstMergeVerdict.conflict,
      merged: null,
    });
    expect(collector.list()).toEqual([]);
    expect(hasRun('vet')).toBe(true);
  });

  it('conflicts, with no Note, on an import left unused, which re-parses cleanly', async () => {
    const ours = `${base}\nfunc (c *Client) Custom() int { return 2 }\n`;
    const theirs = base.replace('return fmt.Sprint(1)', 'return "1"');
    expect((await merge([base, ours, theirs])).verdict).toBe(AstMergeVerdict.conflict);
    expect(collector.list()).toEqual([]);
    expect(hasRun('vet')).toBe(true);
  });

  it('vets a _linux.go file on every host, so its unused import is a conflict', async () => {
    const ours = `${base}\nfunc (c *Client) Custom() int { return 2 }\n`;
    const theirs = base.replace('return fmt.Sprint(1)', 'return "1"');
    expect((await merge([base, ours, theirs], 'platform/widget_linux.go')).verdict).toBe(
      AstMergeVerdict.conflict,
    );
    expect(hasRun('vet')).toBe(true);
  });

  it('resolves a _linux.go file the pinned platform builds, on every host', async () => {
    const outcome = await merge([base, base, theirsWithList], 'platform/widget_linux.go');
    expect(outcome.verdict).toBe(AstMergeVerdict.resolved);
  });

  it('conflicts on a file the pinned platform does not build, on every host', async () => {
    const outcome = await merge([base, base, theirsWithList], 'platform/widget_windows.go');
    expect(outcome.verdict).toBe(AstMergeVerdict.conflict);
    expect(hasRun('list')).toBe(true);
    expect(hasRun('vet')).toBe(false);
  });

  it('raises Toolchain/VersionMismatch and conflicts, running no merge, on another Go', async () => {
    runner.reportedGoVersion = 'go1.26.0';
    expect((await merge([base, base, theirsWithList])).verdict).toBe(AstMergeVerdict.conflict);
    expect(runner.requests).toHaveLength(1);
    expect(collector.list()).toEqual([
      expect.objectContaining({
        code: 'Toolchain/VersionMismatch',
        severity: DiagnosticSeverity.warning,
        target: 'go',
      }),
    ]);
    expect(collector.list()[0]?.message).toMatch(/go1\.27\.3.*go1\.26\.0/);
  });

  it('raises Toolchain/VersionMismatch and conflicts when the Go version is unreadable', async () => {
    runner.reportedGoVersion = '';
    expect((await merge([base, base, theirsWithList])).verdict).toBe(AstMergeVerdict.conflict);
    expect(runner.requests).toHaveLength(1);
    expect(collector.list().map(({ code }) => code)).toEqual(['Toolchain/VersionMismatch']);
    expect(collector.list()[0]?.message).toContain('the installed version is unreadable');
  });

  it('raises Toolchain/VersionMismatch and conflicts when gofmt is missing beside go', async () => {
    const goDirectory = mkdtempSync(join(tmpdir(), 'stainlex-go-without-gofmt-'));
    const goWithoutGofmt: IToolchain = { resolve: () => join(goDirectory, 'go') };
    const incomplete = await GoAstMergeService.load(
      createAstMergeService(),
      goWithoutGofmt,
      runner,
    );
    runner.reportedGoVersion = goGoldenToolchainVersion;
    const files = [
      { path: 'widget/widget.go', target: 'go', base, ours: base, theirs: theirsWithList },
    ];
    expect((await incomplete.merge({ checkout, files }, collector)).verdict).toBe(
      AstMergeVerdict.conflict,
    );
    expect(runner.requests).toHaveLength(1);
    expect(collector.list().map(({ code }) => code)).toEqual(['Toolchain/VersionMismatch']);
    expect(collector.list()[0]?.message).toContain('`gofmt` is missing beside the installed `go`');
    rmSync(goDirectory, { recursive: true, force: true });
  });

  it('passes on the verdict of a file the AST merge left unresolved', async () => {
    const twoInits = `${base}\nfunc init() {}\n\nfunc init() {}\n`;
    expect(await merge([twoInits, twoInits, base])).toEqual({
      verdict: AstMergeVerdict.inputRejected,
      merged: null,
    });
    expect(hasRun('vet')).toBe(false);
  });
});

describe('GoAstMergeService: gofmt never changes custom code', () => {
  it.each([
    ['redundant parentheses', 'if (n > 0) {\n\t\treturn n\n\t}\n\treturn 0'],
    ['an upper-case number literal', 'return n + 0X1F'],
  ])('conflicts when the custom version holds %s', async (_, body) => {
    const ours = `${base}\nfunc (c *Client) Custom(n int) int {\n\t${body}\n}\n`;
    expect((await merge([base, ours, theirsWithList])).verdict).toBe(AstMergeVerdict.conflict);
    expect(hasRun('vet')).toBe(false);
  });

  it('conflicts on a custom // +build line, which gofmt would give a //go:build line', async () => {
    const ours = `// +build linux\n\n${base}`;
    expect((await merge([base, ours, theirsWithList])).verdict).toBe(AstMergeVerdict.conflict);
  });

  it('conflicts on a CRLF custom version, which gofmt would make LF', async () => {
    const ours = `${base}\nfunc (c *Client) Custom() int { return 2 }\n`.replaceAll('\n', '\r\n');
    expect((await merge([base, ours, theirsWithList])).verdict).toBe(AstMergeVerdict.conflict);
  });

  it('conflicts when gofmt would re-align a custom field beside a generated one', async () => {
    const struct = (fields: readonly string[]): string =>
      file('package widget', '', 'type Widget struct {', ...fields, '}');
    const baseStruct = struct(['\tID   string', '\tName string']);
    const ours = struct(['\tID   string', '\tName string', '\tTags []string']);
    const theirs = struct(['\tID          string', '\tName        string', '\tDescription string']);
    expect((await merge([baseStruct, ours, theirs])).verdict).toBe(AstMergeVerdict.conflict);
    expect(collector.list()).toEqual([]);
  });
});
