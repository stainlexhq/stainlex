import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { KeyOrigin } from '../enums/key-origin.enum.js';
import { createConfigModule } from '../config.module.js';
import { honouredKeys } from '../constants/honoured-keys.constant.js';
import { KeyPathService } from './key-path.service.js';
import { KeyOwnershipRegistryService } from './key-ownership-registry.service.js';

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const registry = createConfigModule(
  createSourcePositionsModule().yamlSourceService,
).keyOwnershipRegistryService;

describe('KeyOwnershipRegistryService', () => {
  it('key-ownership constant is up to date with wiki front-matter', () => {
    const run = spawnSync(
      process.execPath,
      ['tools/generate-key-ownership.mjs', '--check', '--root', repositoryRoot],
      { cwd: repositoryRoot, encoding: 'utf8' },
    );

    expect(run.stdout).toContain('matches the wiki front-matter');
    expect(run.status).toBe(0);
  });

  it('finds the owner and phase of a documented key', () => {
    expect(registry.ownerOf('pagination')).toEqual({
      keyPattern: 'pagination',
      feature: 'F13',
      phase: 1,
      origin: KeyOrigin.stainless,
    });
    expect(registry.ownerOf('pagination[0].name')?.keyPattern).toBe('pagination[].name');
  });

  it('prefers the most specific pattern', () => {
    expect(registry.ownerOf('resources.$shared')?.feature).toBe('F7');
    expect(registry.ownerOf('resources.accounts')).toEqual({
      keyPattern: 'resources.*',
      feature: 'F6',
      phase: 1,
      origin: KeyOrigin.stainless,
    });
  });

  it('matches a sub-resource against the resource shape', () => {
    expect(
      registry.ownerOf('resources.accounts.subresources.balances.methods.retrieve')?.keyPattern,
    ).toBe('resources.*.methods.*');
  });

  it('matches a key whose own name contains a dot', () => {
    expect(registry.ownerOf('openapi.code_samples["bump.sh"]')?.feature).toBe('F36');
    expect(registry.ownerOf('environments["eu.sandbox"]')?.keyPattern).toBe('environments.*');
  });

  it('owns a target by its target feature, and no unknown target name', () => {
    expect(registry.ownerOf('targets.kotlin')).toEqual({
      keyPattern: 'targets.kotlin',
      feature: 'F25',
      phase: 4,
      origin: KeyOrigin.stainless,
    });
    expect(registry.ownerOf('targets.typscript')).toBeNull();
  });

  it('leaves OpenAPI extensions out of the config ownership table', () => {
    expect(registry.ownerOf('x-stainless-model')).toBeNull();
  });

  it('suggests the nearest documented sibling within three edits', () => {
    expect(registry.nearestDocumentedKey('client_setings')).toBe('client_settings');
    expect(registry.nearestDocumentedKey('targets.typscript')).toBe('targets.typescript');
    expect(registry.nearestDocumentedKey('resources.accounts.methodz')).toBe(
      'resources.accounts.methods',
    );
    expect(registry.nearestDocumentedKey('completely_unrelated')).toBeNull();
  });

  it('lists the targets a target feature owns', () => {
    expect(registry.listTargetsOwnedBy('F21')).toEqual(['typescript', 'node']);
    expect(registry.listTargetsOwnedBy('F13')).toEqual([]);
  });

  it('has an owner for every M0 honoured key', () => {
    const unowned = honouredKeys.filter(
      (keyPattern) => registry.ownerOf(keyPattern.replaceAll('[]', '[0]')) === null,
    );

    expect(unowned).toEqual([]);
  });

  it('honours the browser keys under typescript, and the state under the deprecated node target, for which 103 reads the typescript twin (F21, M2c task 117)', () => {
    expect(honouredKeys).toEqual(
      expect.arrayContaining([
        'targets.typescript.options.browser',
        'targets.typescript.options.browser.state',
        'targets.typescript.options.browser.message',
        'targets.typescript.options.browser.headers',
        'targets.node.options.browser.state',
      ]),
    );
  });

  it('documents every typescript key under its node synonym, and suggests in the spelling written (OD-53)', () => {
    expect(registry.ownerOf('targets.node.options.enable_treeshaking')?.feature).toBe('F21');
    expect(registry.hasDocumentedDescendants('targets.node.options.browser')).toBe(true);
    expect(registry.nearestDocumentedKey('targets.node.options.package_managr')).toBe(
      'targets.node.options.package_manager',
    );
  });

  it('suggests the nearest of the given names, within three edits, ties to the earlier name', () => {
    const names = ['x-stainless-model', 'x-stainless-model-skip', 'x-stainless-method'];

    expect(registry.findNearestName('x-stainless-modle', names)).toBe('x-stainless-model');
    expect(registry.findNearestName('completely-different-name', names)).toBeNull();
  });

  it('finds the origin of a stainless key, a stainlex key and an undocumented key', () => {
    const originRegistry = new KeyOwnershipRegistryService(
      [
        {
          feature: 'F13',
          phase: 1,
          keyPatterns: ['pagination'],
          stainlexKeyPatterns: ['mcp.tools', 'mcp.tools[].name'],
        },
      ],
      new KeyPathService(),
    );

    expect(originRegistry.findOrigin('pagination')).toBe(KeyOrigin.stainless);
    expect(originRegistry.findOrigin('mcp.tools[0].name')).toBe(KeyOrigin.stainlex);
    expect(originRegistry.findOrigin('mcp.tools')).toBe(KeyOrigin.stainlex);
    expect(originRegistry.findOrigin('nothing_here')).toBeNull();
    expect(registry.findOrigin('pagination')).toBe(KeyOrigin.stainless);
  });
});
