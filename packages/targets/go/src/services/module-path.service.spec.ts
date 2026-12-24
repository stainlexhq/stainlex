import type { IGoTargetModel } from '@stainlex/sdk-model';
import { TargetConfigurationException, UnwritableSdkModelException } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { ModulePathService } from './module-path.service.js';

const modulePathService = new ModulePathService();

/** A `targets.go` model with the given keys; `go` is the target name every Go model carries. */
const goTargetOf = (keys: Partial<IGoTargetModel>): IGoTargetModel => ({
  target: 'go',
  packageName: 'acme',
  ...keys,
});

describe('ModulePathService (M5b task 443)', () => {
  it('f23-acceptance-5: module_path and go_module_path_override that differ raise Go/ModulePathConflict naming both keys', () => {
    const conflicting = goTargetOf({
      modulePath: 'github.com/acme/acme-go',
      goModulePathOverride: 'github.com/acme/override',
    });

    expect(() => modulePathService.resolveModulePath(conflicting)).toThrow(
      TargetConfigurationException,
    );
    expect(() => modulePathService.resolveModulePath(conflicting)).toThrow(
      /targets\.go\.module_path.*targets\.go\.options\.go_module_path_override/,
    );
    try {
      modulePathService.resolveModulePath(conflicting);
    } catch (error) {
      expect(error).toBeInstanceOf(TargetConfigurationException);
      expect(error).toMatchObject({
        target: 'go',
        diagnosticCode: 'Go/ModulePathConflict',
        configKeyPath: 'targets.go.module_path',
      });
    }
  });

  it('accepts the two keys when they are equal', () => {
    const equal = goTargetOf({
      modulePath: 'github.com/acme/acme-go',
      goModulePathOverride: 'github.com/acme/acme-go',
    });

    expect(modulePathService.resolveModulePath(equal)).toBe('github.com/acme/acme-go');
  });

  it('takes whichever one key is set', () => {
    expect(
      modulePathService.resolveModulePath(goTargetOf({ modulePath: 'example.invalid/a' })),
    ).toBe('example.invalid/a');
    expect(
      modulePathService.resolveModulePath(
        goTargetOf({ goModulePathOverride: 'example.invalid/b' }),
      ),
    ).toBe('example.invalid/b');
  });

  it('derives github.com/<org>/<repo> from the production repository, without its branch', () => {
    expect(
      modulePathService.resolveModulePath(goTargetOf({ productionRepo: 'acme/acme-go' })),
    ).toBe('github.com/acme/acme-go');
    expect(
      modulePathService.resolveModulePath(goTargetOf({ productionRepo: 'acme/acme-go#release' })),
    ).toBe('github.com/acme/acme-go');
  });

  it('adds no /vN suffix, whatever the SDK surface (the rule stays UNCONFIRMED)', () => {
    expect(
      modulePathService.resolveModulePath(
        goTargetOf({ productionRepo: 'acme/acme-go', enableV2: true }),
      ),
    ).toBe('github.com/acme/acme-go');
  });

  it('prefers a set key to the production repository', () => {
    expect(
      modulePathService.resolveModulePath(
        goTargetOf({ productionRepo: 'acme/acme-go', goModulePathOverride: 'example.invalid/b' }),
      ),
    ).toBe('example.invalid/b');
  });

  it('resolves no module path when none is set and no repository gives one', () => {
    expect(modulePathService.resolveModulePath(goTargetOf({}))).toBeNull();
    expect(modulePathService.resolveModulePath(goTargetOf({ productionRepo: null }))).toBeNull();
    expect(
      modulePathService.resolveModulePath(goTargetOf({ productionRepo: 'not-a-repo' })),
    ).toBeNull();
    // Only GitHub's owner/name characters name a repository (R45).
    for (const productionRepo of ['a\b/c', 'c:/x', '../x', 'acme/..']) {
      expect(modulePathService.resolveModulePath(goTargetOf({ productionRepo }))).toBeNull();
    }
    expect(modulePathService.resolveModulePath(null)).toBeNull();
  });

  it('writes go 1.22 when go_language_version is not set, and the configured version otherwise', () => {
    const base = goTargetOf({ modulePath: 'example.invalid/a' });

    expect(modulePathService.requireModuleIdentity(base)).toEqual({
      packageName: 'acme',
      modulePath: 'example.invalid/a',
      goVersion: '1.22',
    });
    expect(
      modulePathService.requireModuleIdentity({ ...base, goLanguageVersion: '1.24' }).goVersion,
    ).toBe('1.24');
  });

  it('refuses to name a module with no package name or no module path', () => {
    expect(() => modulePathService.requireModuleIdentity(null)).toThrow(
      UnwritableSdkModelException,
    );
    expect(() =>
      modulePathService.requireModuleIdentity(
        goTargetOf({ packageName: undefined, modulePath: 'a/b' }),
      ),
    ).toThrow(UnwritableSdkModelException);
    expect(() => modulePathService.requireModuleIdentity(goTargetOf({}))).toThrow(
      UnwritableSdkModelException,
    );
  });
});
