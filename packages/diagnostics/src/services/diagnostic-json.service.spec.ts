import { describe, expect, it } from 'vitest';

import { DiagnosticSeverity } from '../enums/diagnostic-severity.enum.js';
import { FixOperationKind } from '../enums/fix-operation-kind.enum.js';
import type { IDiagnostic } from '../interfaces/i-diagnostic.js';
import { DiagnosticJsonService } from './diagnostic-json.service.js';

/** Declares its keys in the opposite order to the JSON output, so the service must reorder them. */
const scrambledDiagnostic: IDiagnostic = {
  fix: 'Rename the key.',
  target: 'typescript',
  location: {
    config: { keyPath: 'targets.node', column: 3, line: 7, file: 'stainless.yml' },
    spec: { jsonPointer: '/paths', column: 1, line: 2, file: 'openapi.yml' },
    surface: { symbol: 'Client.messages.create', target: 'typescript' },
  },
  message: 'A finding.',
  severity: DiagnosticSeverity.warning,
  code: 'Config/UndocumentedKey',
};

describe('DiagnosticJsonService', () => {
  const service = new DiagnosticJsonService();

  it('f4-acceptance-4: toJson is byte-identical across two calls and ends with \\n', () => {
    const diagnostics = [scrambledDiagnostic, scrambledDiagnostic];

    const first = service.toJson(diagnostics);
    const second = service.toJson(diagnostics);

    expect(first).toBe(second);
    expect(first.endsWith('\n')).toBe(true);
  });

  it('writes keys in a fixed order at every level, indented by two spaces', () => {
    const json = service.toJson([scrambledDiagnostic]);
    const written = (JSON.parse(json) as IDiagnostic[])[0];

    expect(Object.keys(written ?? {})).toEqual([
      'code',
      'severity',
      'message',
      'location',
      'target',
      'fix',
    ]);
    expect(Object.keys(written?.location ?? {})).toEqual(['spec', 'config', 'surface']);
    expect(Object.keys(written?.location.surface ?? {})).toEqual(['target', 'symbol']);
    expect(Object.keys(written?.location.spec ?? {})).toEqual([
      'file',
      'line',
      'column',
      'jsonPointer',
    ]);
    expect(Object.keys(written?.location.config ?? {})).toEqual([
      'file',
      'line',
      'column',
      'keyPath',
    ]);
    expect(json.startsWith('[\n  {\n    "code"')).toBe(true);
  });

  it('keeps the input order, writes null for absent locations and leaves out an absent patch', () => {
    const bare: IDiagnostic = {
      ...scrambledDiagnostic,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    };

    expect(service.toJson([bare])).toBe(
      [
        '[',
        '  {',
        '    "code": "Config/UndocumentedKey",',
        '    "severity": "warning",',
        '    "message": "A finding.",',
        '    "location": {',
        '      "spec": null,',
        '      "config": null,',
        '      "surface": null',
        '    },',
        '    "target": null,',
        '    "fix": null',
        '  }',
        ']',
        '',
      ].join('\n'),
    );
  });

  it('writes a patch with its operation keys in a fixed order', () => {
    const patched: IDiagnostic = {
      ...scrambledDiagnostic,
      patch: {
        operations: [
          { value: {}, keyPath: 'readme', kind: FixOperationKind.set },
          { value: null, keyPath: 'diagnostics.ignored.X', kind: FixOperationKind.remove },
        ],
      },
    };

    const written = (JSON.parse(service.toJson([patched])) as IDiagnostic[])[0];

    expect(Object.keys(written ?? {}).at(-1)).toBe('patch');
    expect(written?.patch?.operations.map((operation) => Object.keys(operation))).toEqual([
      ['kind', 'keyPath', 'value'],
      ['kind', 'keyPath', 'value'],
    ]);
    expect(written?.patch?.operations[1]).toEqual({
      kind: 'remove',
      keyPath: 'diagnostics.ignored.X',
      value: null,
    });
  });

  it('writes detail last, after a patch, and leaves out an absent one', () => {
    const detailed: IDiagnostic = {
      detail: 'Owner: F22 (M5).',
      patch: { operations: [{ value: {}, keyPath: 'readme', kind: FixOperationKind.set }] },
      ...scrambledDiagnostic,
    };

    const [written, bare] = JSON.parse(
      service.toJson([detailed, scrambledDiagnostic]),
    ) as IDiagnostic[];

    expect(Object.keys(written ?? {}).slice(-2)).toEqual(['patch', 'detail']);
    expect(written?.detail).toBe('Owner: F22 (M5).');
    expect(Object.keys(bare ?? {})).not.toContain('detail');
  });

  it('writes an empty list as []', () => {
    expect(service.toJson([])).toBe('[]\n');
  });
});
