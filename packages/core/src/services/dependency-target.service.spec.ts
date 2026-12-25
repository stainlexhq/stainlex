import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { targetDependencies } from '@stainlex/config';
import { ReleaseJsonService, ReleaseManifestService } from '@stainlex/release';
import type { ISdkModel } from '@stainlex/sdk-model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { MissingOutputPathException } from '../exceptions/missing-output-path.exception.js';
import { buildAcmeSdkModel } from './acme-model.spec-support.js';
import { DependencyTargetService } from './dependency-target.service.js';

/**
 * `DependencyTargetService` on the acme SDK model (M8 task 733, M10 seams S4–S6): the CLI follows
 * the Go SDK it wraps.
 */
describe('DependencyTargetService', () => {
  const service = new DependencyTargetService(
    targetDependencies,
    new ReleaseManifestService(new ReleaseJsonService()),
  );
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-dependency-target-'));
  let acmeModel: ISdkModel;

  beforeAll(async () => {
    acmeModel = await buildAcmeSdkModel();
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /** The acme model with `accounts.create` and the `Account` model excluded for Go. */
  function buildGoSkippedModel(): ISdkModel {
    return {
      ...acmeModel,
      resources: acmeModel.resources.map((resource) => ({
        ...resource,
        methods: resource.methods.map((method) =>
          method.name === 'create' ? { ...method, excludedTargets: ['go'] } : method,
        ),
      })),
      models: acmeModel.models.map((definition) => ({ ...definition, excludedTargets: ['go'] })),
    };
  }

  /** Lists `<resource>.<method>` for each method a model excludes for a target. */
  function listExcludedMethods(model: ISdkModel, target: string): readonly string[] {
    return model.resources.flatMap((resource) =>
      resource.methods
        .filter(({ excludedTargets }) => excludedTargets.includes(target))
        .map(({ name }) => `${resource.name}.${name}`),
    );
  }

  it('leaves out of the CLI a method the Go SDK skips', () => {
    const goModel = buildGoSkippedModel();
    const cliModel = service.cascadeExclusions('cli', acmeModel, [
      { target: 'go', model: goModel },
    ]);
    expect(listExcludedMethods(cliModel, 'cli')).toEqual(['accounts.create']);
    expect(cliModel.models.map(({ excludedTargets }) => excludedTargets)).toEqual([['cli']]);
    expect(listExcludedMethods(cliModel, 'go')).toEqual([]);
  });

  it('cascades the SDK model’s own Go exclusions when Go has no model of its own', () => {
    const cliModel = service.cascadeExclusions('cli', buildGoSkippedModel(), []);
    expect(listExcludedMethods(cliModel, 'cli')).toEqual(['accounts.create']);
  });

  it('cascades a resource the Go SDK leaves out, and never names the CLI twice', () => {
    const goModel: ISdkModel = {
      ...acmeModel,
      resources: acmeModel.resources.map((resource) => ({
        ...resource,
        excludedTargets: ['go', 'cli'],
      })),
    };
    const cliModel = service.cascadeExclusions('cli', goModel, []);
    expect(cliModel.resources.map(({ excludedTargets }) => excludedTargets)).toEqual([
      ['go', 'cli'],
    ]);
  });

  it('leaves a target without dependencies untouched', async () => {
    const goModel = buildGoSkippedModel();
    expect(service.cascadeExclusions('python', acmeModel, [{ target: 'go', model: goModel }])).toBe(
      acmeModel,
    );
    expect(
      await service.readDependencyReleases('typescript', [
        { target: 'go', outputPath: temporaryRoot },
      ]),
    ).toEqual(new Map());
  });

  it('resolves the Go output path for the CLI check', () => {
    const goOutputPath = join(temporaryRoot, 'sdk-go');
    expect(
      service.resolveDependencyOutputPath('go', [
        { target: 'cli', outputPath: join(temporaryRoot, 'cli') },
        { target: 'go', outputPath: goOutputPath },
      ]),
    ).toBe(goOutputPath);
    expect(() => service.resolveDependencyOutputPath('go', [])).toThrow(
      MissingOutputPathException,
    );
  });

  it('gives the CLI the released Go SDK version', async () => {
    const goOutputPath = mkdtempSync(join(temporaryRoot, 'go-'));
    writeFileSync(join(goOutputPath, '.release-please-manifest.json'), '{\n  ".": "1.4.0"\n}\n');
    expect(
      await service.readDependencyReleases('cli', [{ target: 'go', outputPath: goOutputPath }]),
    ).toEqual(new Map([['go', { version: '1.4.0', goSumLines: [] }]]));
  });

  it('gives the CLI no Go release when the Go output has no manifest yet', async () => {
    const goOutputPath = mkdtempSync(join(temporaryRoot, 'go-new-'));
    expect(
      await service.readDependencyReleases('cli', [{ target: 'go', outputPath: goOutputPath }]),
    ).toEqual(new Map());
  });
});
