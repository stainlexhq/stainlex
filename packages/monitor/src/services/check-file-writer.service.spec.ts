import type * as NodeFs from 'node:fs';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';

import { ComparisonOperator } from '../enums/comparison-operator.enum.js';
import { AssertionSource } from '../enums/assertion-source.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';
import type { IMonitorCheckFile } from '../interfaces/i-monitor-check-file.js';
import type { IPlannedFile } from '../interfaces/i-planned-file.js';
import { CheckFileWriterService } from './check-file-writer.service.js';

/** Lets a test create a file at the moment the writer's pre-check looks for it. */
const preCheckHook = vi.hoisted(() => ({ onCheck: null as ((path: string) => void) | null }));

vi.mock('node:fs', async (importOriginal) => {
  const original = await importOriginal<typeof NodeFs>();
  return {
    ...original,
    existsSync: (path: string): boolean => {
      const result = original.existsSync(path);
      preCheckHook.onCheck?.(path);
      return result;
    },
  };
});

/** A multi-line script with leading spaces, a blank line, trailing spaces and a tab: the awkward cases. */
const awkwardScript = '  const a = 1;\n\n\tconst b = "x: #y";   \n  return a + b;\n';

/** A check built with its keys in the wrong order, so the writer's order is what the output shows. */
const buildCheck = (name: string, script = awkwardScript): IMonitorCheckFile => ({
  steps: [
    {
      scripts: { after: script, before: 'one-liner();' },
      assert: [{ value: 200, is: ComparisonOperator.equals, source: AssertionSource.status }],
      request: { url: 'https://example.test/x', method: 'GET' },
      name: 'first',
    },
  ],
  retries: 1,
  name,
});

const plan = (path: string, check: IMonitorCheckFile | null, text = 'text\n'): IPlannedFile => ({
  path,
  text,
  check,
});

describe('CheckFileWriterService', () => {
  let directory: string;
  let writer: CheckFileWriterService;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'stainlex-monitor-'));
    writer = new CheckFileWriterService(directory);
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('writes the same bytes on two runs', () => {
    const first = writer.toYaml(buildCheck('a'), 'Imported from Runscope bucket b');
    const second = writer.toYaml(buildCheck('a'), 'Imported from Runscope bucket b');
    expect(second).toBe(first);
    expect(
      first.startsWith('# Imported from Runscope bucket b\nname: a\nretries: 1\nsteps:\n'),
    ).toBe(true);
    expect(first).not.toContain('\r');
    expect(first.indexOf('name: first')).toBeLessThan(first.indexOf('request:'));
    expect(first.indexOf('request:')).toBeLessThan(first.indexOf('assert:'));
    expect(first.indexOf('assert:')).toBeLessThan(first.indexOf('scripts:'));
    expect(first.indexOf('before:')).toBeLessThan(first.indexOf('after:'));
    const outcome = writer.writeAll([plan('a.monitor.yml', buildCheck('a'), first)], false);
    expect(readFileSync(join(directory, 'a.monitor.yml'), 'utf8')).toBe(first);
    expect(outcome.writtenPaths).toEqual(['a.monitor.yml']);
  });

  it('keeps a script byte for byte in a block scalar', () => {
    const text = writer.toYaml(buildCheck('a'), 'src');
    expect(text).toMatch(/before: \|-?\n/);
    expect(text).toMatch(/after: \|/);
    const parsed = parse(text) as IMonitorCheckFile;
    expect(parsed.steps[0]?.scripts?.after).toBe(awkwardScript);
    expect(parsed.steps[0]?.scripts?.before).toBe('one-liner();');
  });

  it('writes a condition block with its if before its steps, in key order', () => {
    const check: IMonitorCheckFile = {
      name: 'a',
      steps: [
        {
          steps: [{ pause: '2s' }],
          if: { right: '1', is: ComparisonOperator.equals, left: '{{id}}' },
          note: 'block',
        },
      ],
    };
    const text = writer.toYaml(check, 'src');
    expect(text).toContain(
      'if:\n      left: "{{id}}"\n      is: equals\n      right: "1"\n    steps:\n      - pause: 2s\n',
    );
    expect(parse(text)).toMatchObject({
      steps: [{ if: { left: '{{id}}' }, steps: [{ pause: '2s' }] }],
    });
  });

  it('writes markers in key order: a step marker after name and note, the check list after the steps', () => {
    const marker = {
      action: 'Rebuild it.',
      reason: 'No equivalent.',
      sourcePath: '/steps/0/step_type',
      stepType: 'ghost',
      from: ImportSource.runscope,
    };
    const check: IMonitorCheckFile = {
      unconverted: [
        {
          action: 'Fix it.',
          reason: 'Not converted.',
          sourcePath: '/environments/0/verify_ssl',
          field: 'environments.verify_ssl',
          from: ImportSource.runscope,
        },
      ],
      steps: [{ unconverted: marker, note: 'ui' }],
      name: 'a',
    };
    const text = writer.toYaml(check, 'src');
    expect(text).toBe(
      [
        '# src',
        'name: a',
        'steps:',
        '  - note: ui',
        '    unconverted:',
        '      from: runscope',
        '      stepType: ghost',
        '      sourcePath: /steps/0/step_type',
        '      reason: No equivalent.',
        '      action: Rebuild it.',
        'unconverted:',
        '  - from: runscope',
        '    field: environments.verify_ssl',
        '    sourcePath: /environments/0/verify_ssl',
        '    reason: Not converted.',
        '    action: Fix it.',
        '',
      ].join('\n'),
    );
    expect(writer.writeAll([{ path: 'a.monitor.yml', text, check }], true).diagnostics).toEqual([]);
  });

  it('refuses to overwrite and writes nothing else', () => {
    writeFileSync(join(directory, 'b.monitor.yml'), 'mine\n');
    const outcome = writer.writeAll(
      [plan('a.monitor.yml', buildCheck('a')), plan('b.monitor.yml', buildCheck('b'))],
      false,
    );
    expect(outcome.diagnostics.map((d) => d.code)).toEqual(['Monitor/ImportTargetExists']);
    expect(outcome.writtenPaths).toEqual([]);
    expect(readdirSync(directory)).toEqual(['b.monitor.yml']);
    expect(readFileSync(join(directory, 'b.monitor.yml'), 'utf8')).toBe('mine\n');
  });

  it('writes nothing under dry run', () => {
    const outcome = writer.writeAll([plan('sub/a.monitor.yml', buildCheck('a'))], true);
    expect(outcome.plannedPaths).toEqual(['sub/a.monitor.yml']);
    expect(outcome.writtenPaths).toEqual([]);
    expect(outcome.diagnostics).toEqual([]);
    expect(readdirSync(directory)).toEqual([]);
  });

  it('refuses a path that escapes the target directory', () => {
    const outcome = writer.writeAll(
      [plan('ok.monitor.yml', null), plan('../escape.yml', null)],
      false,
    );
    expect(outcome.diagnostics.map((d) => d.code)).toEqual(['Monitor/ImportFileInvalid']);
    expect(existsSync(join(directory, 'ok.monitor.yml'))).toBe(false);
    expect(existsSync(join(directory, '..', 'escape.yml'))).toBe(false);
  });

  it('refuses a check that breaks the schema before writing anything', () => {
    const broken: IMonitorCheckFile = { name: 'Bad Name', steps: [] };
    const outcome = writer.writeAll(
      [plan('a.monitor.yml', buildCheck('a')), plan('z.monitor.yml', broken)],
      false,
    );
    expect(outcome.diagnostics.map((d) => d.code)).toEqual(['Monitor/ImportFileInvalid']);
    expect(readdirSync(directory)).toEqual([]);
  });

  it('maps a racing existing file to Monitor/ImportTargetExists', () => {
    preCheckHook.onCheck = (path: string): void => {
      if (path.endsWith('b.monitor.yml')) {
        writeFileSync(path, 'raced\n');
      }
    };
    const outcome = writer.writeAll(
      [plan('a.monitor.yml', buildCheck('a')), plan('b.monitor.yml', buildCheck('b'))],
      false,
    );
    preCheckHook.onCheck = null;
    expect(outcome.diagnostics.map((d) => d.code)).toEqual(['Monitor/ImportTargetExists']);
    expect(outcome.diagnostics[0]?.message).toContain('b.monitor.yml');
    expect(outcome.writtenPaths).toEqual(['a.monitor.yml']);
    expect(readFileSync(join(directory, 'b.monitor.yml'), 'utf8')).toBe('raced\n');
  });

  it('accepts a first segment that only starts with two dots', () => {
    const outcome = writer.writeAll([plan('..foo/x.yml', null)], false);
    expect(outcome.diagnostics).toEqual([]);
    expect(existsSync(join(directory, '..foo', 'x.yml'))).toBe(true);
    const refused = writer.writeAll([plan('..', null), plan('../x', null)], true);
    expect(refused.diagnostics).toHaveLength(2);
  });
});
