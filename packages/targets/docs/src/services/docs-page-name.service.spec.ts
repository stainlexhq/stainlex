import type { IMethodModel, IResourceModel, ISdkModel } from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { DocsPageNameService } from './docs-page-name.service.js';

/** The names a page cannot be served under (M20 task 1552). */
describe('DocsPageNameService', () => {
  const service = new DocsPageNameService();

  /** A method, reduced to what the service reads. */
  function method(name: string, isDocumented = true): IMethodModel {
    return {
      name,
      isDocumented,
      specPointer: '/paths/~1pets/get',
      configKeyPath: `resources.pets.methods.${name}`,
    } as IMethodModel;
  }

  /** A resource, reduced to what the service reads. */
  function resource(
    name: string,
    content: Partial<Pick<IResourceModel, 'methods' | 'subresources' | 'isDocumented'>> = {},
  ): IResourceModel {
    return {
      name,
      isDocumented: true,
      methods: [],
      subresources: [],
      ...content,
    } as IResourceModel;
  }

  function subjectsOf(
    resources: readonly IResourceModel[],
    clientMethods: readonly IMethodModel[] = [],
  ): ReadonlyArray<string | undefined> {
    const model = { client: { methods: clientMethods }, resources } as ISdkModel;
    return service.findShapes(model).map(({ subject }) => subject);
  }

  it.each(['pets', 'list_all', 'retrieve-2', '$client', 'v1.2', 'größe', '注文'])(
    'accepts the name %s',
    (name) => {
      expect(subjectsOf([resource(name, { methods: [method(name)] })])).toEqual([]);
    },
  );

  it.each(['a/b', 'a\\b', '..', '.', '', 'a b', 'a?b', 'a#b', 'a%2Fb', 'a:b', 'a.', '<b>', 'a\n'])(
    'refuses the name %j',
    (name) => {
      expect(subjectsOf([resource('pets', { methods: [method(name)] })])).toEqual([`pets.${name}`]);
    },
  );

  it('names every bad resource, sub-resource and client method, in model order', () => {
    const resources = [
      resource('pet store', { subresources: [resource('a/b', { methods: [method('x y')] })] }),
    ];

    expect(subjectsOf(resources, [method('ping me')])).toEqual([
      'ping me',
      'pet store',
      'pet store.a/b',
      'pet store.a/b.x y',
    ]);
  });

  it('leaves alone what gets no page', () => {
    expect(
      subjectsOf([
        resource('a b', { isDocumented: false, methods: [method('c d')] }),
        resource('pets', { methods: [method('x y', false)] }),
      ]),
    ).toEqual([]);
  });

  it('says what to do, and where', () => {
    const model = {
      client: { methods: [] },
      resources: [resource('pets', { subresources: [resource('a/b')] })],
    } as unknown as ISdkModel;

    expect(service.findShapes(model)).toEqual([
      expect.objectContaining({
        configKeyPath: 'resources.pets.subresources.a/b',
        subject: 'pets.a/b',
        userPhrase:
          'its name cannot be part of a page address; rename it in the config, with letters, digits, `_` and `-` (`a/b`)',
      }),
    ]);
  });
});
