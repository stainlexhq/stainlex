import { mkdtempSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type ITargetOutputPath, targetDependencies } from '@stainlex/config';
import type { ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { MissingOutputPathException } from '../exceptions/missing-output-path.exception.js';
import { buildAcmeSdkModel } from './acme-model.spec-support.js';
import { DependencyTargetService } from './dependency-target.service.js';

/**
 * `DependencyTargetService` on the acme SDK model (M8 task 733, M10 seams S4–S6): the CLI follows
 * the Go SDK it wraps.
 */
describe('DependencyTargetService', () => {
  const service = new DependencyTargetService(targetDependencies);
  const outputRoot = join(tmpdir(), 'stainlex-dependency-target');
  let acmeModel: ISdkModel;

  beforeAll(async () => {
    acmeModel = await buildAcmeSdkModel();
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

  it('cascades a resource and a nested sub-resource the Go SDK leaves out', () => {
    const [accounts] = acmeModel.resources;
    if (accounts === undefined) {
      throw new Error('the acme model has no accounts resource');
    }
    const cards = { ...accounts, name: 'cards', excludedTargets: ['go'], subresources: [] };
    const goModel: ISdkModel = {
      ...acmeModel,
      resources: [{ ...accounts, excludedTargets: ['go'], subresources: [cards] }],
    };
    const [cliAccounts] = service.cascadeExclusions('cli', goModel, []).resources;
    expect(cliAccounts?.excludedTargets).toEqual(['go', 'cli']);
    expect(cliAccounts?.subresources.map(({ excludedTargets }) => excludedTargets)).toEqual([
      ['go', 'cli'],
    ]);
  });

  it('leaves out of the CLI a $client method the Go SDK skips', () => {
    const [accounts] = acmeModel.resources;
    const [method] = accounts?.methods ?? [];
    if (method === undefined) {
      throw new Error('the acme model has no accounts method');
    }
    const withClientMethod = (excludedTargets: readonly string[]): ISdkModel => ({
      ...acmeModel,
      client: { ...acmeModel.client, methods: [{ ...method, excludedTargets }] },
    });
    const cliModel = service.cascadeExclusions('cli', withClientMethod([]), [
      { target: 'go', model: withClientMethod(['go']) },
    ]);
    expect(cliModel.client.methods.map(({ excludedTargets }) => excludedTargets)).toEqual([
      ['cli'],
    ]);
    // A resource method of the same name is another member.
    expect(listExcludedMethods(cliModel, 'cli')).toEqual([]);
  });

  it('never names the CLI twice', () => {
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

  it('leaves a target without dependencies untouched', () => {
    const goModel = buildGoSkippedModel();
    expect(service.cascadeExclusions('python', acmeModel, [{ target: 'go', model: goModel }])).toBe(
      acmeModel,
    );
  });

  it('refuses to integrate the CLI without its Go SDK, saying what to do (M10 task 835)', () => {
    const toPaths = (...targets: string[]): ITargetOutputPath[] =>
      targets.map((target) => ({ target, outputPath: join(outputRoot, target) }));

    expect(() => service.requireDependencies(toPaths('cli', 'python'))).toThrow(
      'The cli target is built on the go target, which this run does not build. Build both: add --target go, or leave --target out to build every target.',
    );
    expect(service.requireDependencies(toPaths('cli', 'go'))).toEqual(toPaths('cli', 'go'));
    expect(service.requireDependencies(toPaths('python'))).toEqual(toPaths('python'));
  });

  it('says which dependency the run does not build, for the hint of a failed check', () => {
    const listEarlier = (...enabledTargets: string[]): readonly string[] | undefined =>
      service.describeDependencies('cli', { enabledTargets, targetOutputPaths: [] })
        .earlierDependencies;

    expect(listEarlier('cli')).toEqual(['go']);
    expect(listEarlier('go', 'cli')).toEqual([]);
  });

  it('resolves the Go output path for the CLI check', () => {
    // Any folder that exists stands for a Go SDK an earlier run built.
    const goOutputPath = tmpdir();
    const resolve = (outputPath: string): string =>
      service.resolveDependencyOutputPath('cli', 'go', [
        { target: 'cli', outputPath: join(outputRoot, 'cli') },
        { target: 'go', outputPath },
      ]);
    expect(resolve(goOutputPath)).toBe(goOutputPath);
    expect(() => service.resolveDependencyOutputPath('cli', 'go', [])).toThrow(
      MissingOutputPathException,
    );
    expect(() => resolve(join(goOutputPath, 'stainlex-never-built'))).toThrow(
      'Build both: add --target go',
    );
    const emptyPath = mkdtempSync(join(tmpdir(), 'stainlex-empty-go-'));
    expect(() => resolve(emptyPath)).toThrow('Build both: add --target go');
    rmdirSync(emptyPath);
  });
});
