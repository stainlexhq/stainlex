import {
  type IMethodModel,
  type IPaginationSchemeModel,
  type ISdkModel,
  PaginationKind,
  ParameterLocation,
} from '@stainlex/sdk-model';
import {
  type ITargetWriter,
  type IUnwritableShape,
  UnwritableShapeKind,
} from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildAcmeSdkModel } from './acme-model.spec-support.js';
import { ShapeMemberService } from './shape-member.service.js';
import { SkippedMemberCascadeService } from './skipped-member-cascade.service.js';
import { SkippedReadmeExampleService } from './skipped-readme-example.service.js';
import { UnsupportedSkipService } from './unsupported-skip.service.js';

/** A pagination scheme the acme model does not declare, which the specs below give it. */
const pageScheme: IPaginationSchemeModel = {
  name: 'page',
  kind: PaginationKind.offset,
  description: null,
  paramLocation: ParameterLocation.query,
  continuesOnEmptyItems: false,
  requestProperties: [],
  responseProperties: [],
};

/** A refusal, located and worded as a writer's registry row gives it. */
function toShape(
  location: Pick<IUnwritableShape, 'specPointer' | 'configKeyPath'>,
): IUnwritableShape {
  return {
    kind: UnwritableShapeKind.httpMethod,
    ...location,
    owner: 'F22 (M5)',
    description: 'a test refusal',
    userPhrase: 'test shapes are not supported',
  };
}

/**
 * `ShapeMemberService` and `UnsupportedSkipService` on the acme SDK model (task 1313): which member a
 * shape belongs to, and the fixed point of the skips.
 */
describe('UnsupportedSkipService', () => {
  const shapeMemberService = new ShapeMemberService();
  const service = new UnsupportedSkipService(
    shapeMemberService,
    new SkippedMemberCascadeService(shapeMemberService),
    new SkippedReadmeExampleService(shapeMemberService),
  );
  let acmeModel: ISdkModel;
  let pagedModel: ISdkModel;

  beforeAll(async () => {
    acmeModel = await buildAcmeSdkModel();
    const [accounts] = acmeModel.resources;
    if (accounts === undefined) {
      throw new Error('the acme model has no accounts resource');
    }
    const toPaged = (method: IMethodModel): IMethodModel => {
      if (method.name !== 'retrieve' || method.responseType === null) {
        return method;
      }
      const pagination = {
        schemeName: 'page',
        itemType: method.responseType,
        itemName: null,
        hasPageAlias: false,
      };
      return { ...method, pagination };
    };
    pagedModel = {
      ...acmeModel,
      paginationSchemes: [pageScheme],
      resources: [{ ...accounts, methods: accounts.methods.map(toPaged) }],
    };
  });

  /** A writer that refuses each shape until the skips leave its member out. */
  function createWriter(
    refuse: (model: ISdkModel) => readonly IUnwritableShape[],
  ): Pick<ITargetWriter, 'target' | 'inspect'> {
    return { target: 'python', inspect: (model) => ({ shapes: refuse(model), warnings: [] }) };
  }

  it('resolves a shape to its method by operation, by config key, and by parameter', () => {
    const resolve = (shape: IUnwritableShape): string | undefined =>
      shapeMemberService.resolveMember(shape, acmeModel)?.name;

    expect(resolve(toShape({ specPointer: '/paths/~1accounts/post', configKeyPath: null }))).toBe(
      'accounts.create',
    );
    expect(
      resolve(
        toShape({
          specPointer: null,
          configKeyPath: 'resources.accounts.methods.retrieve.paginated',
        }),
      ),
    ).toBe('accounts.retrieve');
    expect(
      resolve(
        toShape({ specPointer: '/components/schemas/Account/properties/id', configKeyPath: null }),
      ),
    ).toBe('Account');
    expect(resolve(toShape({ specPointer: null, configKeyPath: 'client_settings.opts' }))).toBe(
      undefined,
    );
  });

  it('drops a refused pagination scheme with the methods that use it', () => {
    const schemeShape = toShape({ specPointer: null, configKeyPath: 'pagination[0]' });
    const writer = createWriter((model) =>
      model.paginationSchemes.length > 0 ? [schemeShape] : [],
    );

    const outcome = service.skipUnsupported(writer, pagedModel, writer.inspect(pagedModel));

    expect(outcome.inspection.shapes).toEqual([]);
    expect(outcome.writtenModel.paginationSchemes).toEqual([]);
    expect(
      outcome.skippedMembers.map(({ name, reason, isPatchable }) => ({
        name,
        reason,
        isPatchable,
      })),
    ).toEqual([
      {
        name: 'accounts.retrieve',
        reason: 'its pagination scheme `page` cannot be written yet: test shapes are not supported',
        isPatchable: false,
      },
    ]);
  });

  it('blocks when a skip does not clear its shape', () => {
    const methodShape = toShape({ specPointer: '/paths/~1accounts/post', configKeyPath: null });
    const writer = createWriter(() => [methodShape]);

    const outcome = service.skipUnsupported(writer, acmeModel, writer.inspect(acmeModel));

    expect(outcome.inspection.shapes).toEqual([methodShape]);
    expect(outcome.skippedMembers).toEqual([]);
    expect(outcome.writtenModel).toBe(acmeModel);
  });

  it('reports the shapes of every pass when a later pass blocks', () => {
    const methodShape = toShape({ specPointer: '/paths/~1accounts/post', configKeyPath: null });
    const clientShape = toShape({ specPointer: null, configKeyPath: 'client_settings.opts' });
    const writer = createWriter((model) => {
      const create = model.resources[0]?.methods.find(({ name }) => name === 'create');
      return create?.excludedTargets.includes('python') === true ? [clientShape] : [methodShape];
    });

    const outcome = service.skipUnsupported(writer, acmeModel, writer.inspect(acmeModel));

    expect(outcome.inspection.shapes).toEqual([methodShape, clientShape]);
    expect(outcome.skippedMembers).toEqual([]);
    expect(outcome.writtenModel).toBe(acmeModel);
  });
});
