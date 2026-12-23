import { FixOperationKind, type IFixPatch } from '@stainlex/diagnostics';
import { YamlEditService } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { FixPatchMoveDestinationInvalidException } from '../exceptions/fix-patch-move-destination-invalid.exception.js';
import { FixPatchValueInvalidException } from '../exceptions/fix-patch-value-invalid.exception.js';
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

  describe('skip patches (M18 task 1313)', () => {
    const methods = [
      'resources:',
      '  pets:',
      '    methods:',
      '      retrieve: get /pets/{id} # by id',
      '      list: { endpoint: get /pets, skip: [go] }',
      '',
    ].join('\n');
    const skipPatch = (method: string, target: string): IFixPatch => ({
      operations: [
        {
          kind: FixOperationKind.expand,
          keyPath: `resources.pets.methods.${method}`,
          value: 'endpoint',
        },
        {
          kind: FixOperationKind.append,
          keyPath: `resources.pets.methods.${method}.skip`,
          value: target,
        },
      ],
    });

    it('turns a short-form method into its object form and adds the target to its skip list', () => {
      expect(service.applyFixPatch(methods, skipPatch('retrieve', 'python'))).toBe(
        [
          'resources:',
          '  pets:',
          '    methods:',
          '      retrieve: { endpoint: "get /pets/{id}", skip: [python] } # by id',
          '      list: { endpoint: get /pets, skip: [go] }',
          '',
        ].join('\n'),
      );
    });

    it('adds a second target to an existing skip list, and changes nothing applied twice', () => {
      const once = service.applyFixPatch(methods, skipPatch('list', 'python'));
      const twice = service.applyFixPatch(once, skipPatch('list', 'python'));

      expect(once).toContain('list: { endpoint: get /pets, skip: [go, python] }');
      expect(twice).toBe(once);
    });

    it('composes two targets on one short-form method', () => {
      const patched = service.applyFixPatch(
        service.applyFixPatch(methods, skipPatch('retrieve', 'python')),
        skipPatch('retrieve', 'go'),
      );

      expect(patched).toContain('retrieve: { endpoint: "get /pets/{id}", skip: [python, go] }');
    });

    it('edits only what it adds, keeping every other byte as the file had it (review M6)', () => {
      const untouched = [
        'organization:   { name: acme }   # spaced as written',
        'targets: [ typescript ]',
        '',
      ].join('\n');

      expect(service.applyFixPatch(`${untouched}${methods}`, skipPatch('retrieve', 'go'))).toBe(
        `${untouched}${methods.replace('get /pets/{id} #', '{ endpoint: "get /pets/{id}", skip: [go] } #')}`,
      );
    });

    it('adds a line to a block skip list and a block method, indented as their last entry', () => {
      const blockMethods = [
        'resources:',
        '  pets:',
        '    methods:',
        '      list:',
        '        endpoint: get /pets',
        '        skip:',
        '          - go # not yet',
        '      retrieve:',
        '        endpoint: get /pets/{id}',
        'targets: {}',
        '',
      ].join('\n');

      const patched = service.applyFixPatch(
        service.applyFixPatch(blockMethods, skipPatch('list', 'python')),
        skipPatch('retrieve', 'python'),
      );

      expect(patched).toBe(
        [
          'resources:',
          '  pets:',
          '    methods:',
          '      list:',
          '        endpoint: get /pets',
          '        skip:',
          '          - go # not yet',
          '          - python',
          '      retrieve:',
          '        endpoint: get /pets/{id}',
          '        skip: [python]',
          'targets: {}',
          '',
        ].join('\n'),
      );
    });

    it('refuses an append with no value', () => {
      expect(() =>
        service.applyFixPatch(methods, {
          operations: [{ kind: FixOperationKind.append, keyPath: 'a.skip', value: null }],
        }),
      ).toThrow(FixPatchValueInvalidException);
    });
  });

  it('returns the text unchanged for a patch with no operations', () => {
    expect(service.applyFixPatch(config, { operations: [] })).toBe(config);
  });

  it('describes each operation kind, one clause per operation (M18 task 1365)', () => {
    const patch: IFixPatch = {
      operations: [
        { kind: FixOperationKind.set, keyPath: 'readme', value: {} },
        { kind: FixOperationKind.remove, keyPath: 'diagnostics.ignored.X', value: null },
        { kind: FixOperationKind.move, keyPath: 'a.b', value: 'c.d' },
        { kind: FixOperationKind.expand, keyPath: 'r.m', value: 'endpoint' },
        { kind: FixOperationKind.append, keyPath: 'r.m.skip', value: 'python' },
      ],
    };

    expect(service.describeFixPatch(patch)).toBe(
      'added `readme: {}`; removed `diagnostics.ignored.X`; moved `a.b` to `c.d`; expanded `r.m` under `endpoint`; added `python` to `r.m.skip`',
    );
  });
});
