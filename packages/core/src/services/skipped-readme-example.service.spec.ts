import type { IMethodModel, IReadmeExampleModel, ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildAcmeSdkModel } from './acme-model.spec-support.js';
import { ShapeMemberService } from './shape-member.service.js';
import { SkippedReadmeExampleService } from './skipped-readme-example.service.js';

/** A README example of the acme `accounts.create`, the slot's name set. */
function toExample(
  name: string,
  methodName: string,
  resourcePath = ['accounts'],
): IReadmeExampleModel {
  return {
    name,
    resourcePath,
    methodName,
    params: { name: 'Jane' },
    responseProperty: null,
    assignTo: null,
    fileParam: null,
    filePath: null,
    exampleProperties: null,
  };
}

/**
 * `SkippedReadmeExampleService` (task 1367, ruling RD-1): a README example never calls a method
 * `--skip-unsupported` left out of the target.
 */
describe('SkippedReadmeExampleService', () => {
  const service = new SkippedReadmeExampleService(new ShapeMemberService());
  let acmeModel: ISdkModel;

  beforeAll(async () => {
    acmeModel = await buildAcmeSdkModel();
  });

  /**
   * The acme model with `accounts.create` and `accounts.retrieve` as the README examples call them,
   * a method that takes no argument beside them, and the given methods left out of python.
   */
  function stage(leftOut: readonly string[], examples: readonly IReadmeExampleModel[]): ISdkModel {
    const [accounts] = acmeModel.resources;
    const create = accounts?.methods.find(({ name }) => name === 'create');
    if (accounts === undefined || create === undefined) {
      throw new Error('the acme model has no accounts.create');
    }
    const ping: IMethodModel = { ...create, name: 'ping', parameters: [] };
    const methods = [...accounts.methods, ping].map((method) =>
      leftOut.includes(method.name)
        ? { ...method, excludedTargets: [...method.excludedTargets, 'python'] }
        : method,
    );
    return {
      ...acmeModel,
      resources: [{ ...accounts, methods }, ...acmeModel.resources.slice(1)],
      readmeExamples: examples,
    };
  }

  it('keeps every example whose method the target writes', () => {
    const examples = [toExample('default', 'create')];

    expect(service.resolveReadmeExamples(stage([], examples), 'python')).toEqual({
      readmeExamples: examples,
      fallbacks: [],
    });
  });

  it('writes no README call to a skipped method: a slot falls back to the default example, one finding', () => {
    const outcome = service.resolveReadmeExamples(
      stage(
        ['retrieve'],
        [
          toExample('default', 'create'),
          toExample('errors', 'retrieve'),
          toExample('retries', 'retrieve'),
        ],
      ),
      'python',
    );

    expect(outcome.readmeExamples.map(({ name, methodName }) => `${name}:${methodName}`)).toEqual([
      'default:create',
      'errors:create',
      'retries:create',
    ]);
    expect(outcome.fallbacks).toEqual([
      {
        target: 'python',
        skippedMethod: 'accounts.retrieve',
        fallbackMethod: 'accounts.create',
        slots: ['errors', 'retries'],
      },
    ]);
  });

  it('writes no README call to a skipped method: a skipped default falls back to the first method that needs no argument', () => {
    const outcome = service.resolveReadmeExamples(
      stage(['create'], [toExample('default', 'create'), toExample('errors', 'create')]),
      'python',
    );

    expect(
      outcome.readmeExamples.map(({ name, methodName, params }) => [name, methodName, params]),
    ).toEqual([
      ['default', 'ping', {}],
      ['errors', 'ping', {}],
    ]);
    expect(outcome.fallbacks).toEqual([
      {
        target: 'python',
        skippedMethod: 'accounts.create',
        fallbackMethod: 'accounts.ping',
        slots: ['default', 'errors'],
      },
    ]);
  });

  it('leaves the examples out when no written method takes no argument', () => {
    const outcome = service.resolveReadmeExamples(
      stage(['create', 'ping'], [toExample('default', 'create')]),
      'python',
    );

    expect(outcome.readmeExamples).toEqual([]);
    expect(outcome.fallbacks).toEqual([
      {
        target: 'python',
        skippedMethod: 'accounts.create',
        fallbackMethod: null,
        slots: ['default'],
      },
    ]);
  });

  it('reads only the given target: a method another target leaves out stays', () => {
    const examples = [toExample('default', 'create')];

    expect(service.resolveReadmeExamples(stage(['create'], examples), 'go').readmeExamples).toEqual(
      examples,
    );
  });
});
