import { FixOperationKind } from '@stainlex/diagnostics';
import { YamlEditService } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { FixPatchMoveDestinationInvalidException } from '../exceptions/fix-patch-move-destination-invalid.exception.js';
import { ConfigFixPatchService } from './config-fix-patch.service.js';
import { KeyPathService } from './key-path.service.js';

const config = [
  '# The acme SDK.',
  'organization: { name: acme }',
  'diagnostics:',
  '  ignored:',
  '    "Config/Odd.Code": true',
  '    OpenAPISpecFatalError: true # dropped',
  'targets:',
  '  typescript: { package_name: acme }',
  '',
].join('\n');

describe('ConfigFixPatchService', () => {
  const service = new ConfigFixPatchService(new KeyPathService(), new YamlEditService());

  it('applies the operations in order, parsing each key path with the config syntax', () => {
    const patched = service.applyFixPatch(config, {
      operations: [
        {
          kind: FixOperationKind.remove,
          keyPath: 'diagnostics.ignored.OpenAPISpecFatalError',
          value: null,
        },
        {
          kind: FixOperationKind.remove,
          keyPath: 'diagnostics.ignored["Config/Odd.Code"]',
          value: null,
        },
        { kind: FixOperationKind.set, keyPath: 'resources', value: {} },
      ],
    });

    expect(patched).toBe(
      [
        '# The acme SDK.',
        'organization: { name: acme }',
        'diagnostics:',
        '  ignored: {}',
        'targets:',
        '  typescript: { package_name: acme }',
        'resources: {}',
        '',
      ].join('\n'),
    );
  });

  it('moves a key to the key path its value names', () => {
    const patched = service.applyFixPatch(config, {
      operations: [
        {
          kind: FixOperationKind.move,
          keyPath: 'targets.typescript',
          value: 'resources.$shared.typescript',
        },
      ],
    });

    expect(patched).toBe(
      [
        '# The acme SDK.',
        'organization: { name: acme }',
        'diagnostics:',
        '  ignored:',
        '    "Config/Odd.Code": true',
        '    OpenAPISpecFatalError: true # dropped',
        'targets: {}',
        'resources:',
        '  $shared:',
        '    typescript: { package_name: acme }',
        '',
      ].join('\n'),
    );
  });

  it('refuses a move with no destination instead of deleting the key', () => {
    expect(() =>
      service.applyFixPatch(config, {
        operations: [{ kind: FixOperationKind.move, keyPath: 'targets.typescript', value: null }],
      }),
    ).toThrow(FixPatchMoveDestinationInvalidException);
  });

  it('returns the text unchanged for a patch with no operations', () => {
    expect(service.applyFixPatch(config, { operations: [] })).toBe(config);
  });
});
