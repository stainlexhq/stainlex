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

  it.each([
    ['Pets', 'pets'],
    ['getURL', 'getUrl'],
    ['caf\u00e9', 'cafe\u0301'],
  ])('refuses %s and %s side by side, naming both', (first, second) => {
    const methods = [method(first), method(second)];

    expect(subjectsOf([resource(first), resource(second)])).toEqual([second]);
    expect(subjectsOf([], methods)).toEqual([second]);
    expect(subjectsOf([resource('a', { methods })])).toEqual([`a.${second}`]);
    expect(
      subjectsOf([resource('a', { subresources: [resource(first), resource(second)] })]),
    ).toEqual([`a.${second}`]);
    const model = {
      client: { methods: [] },
      resources: [resource(first), resource(second)],
    } as unknown as ISdkModel;
    expect(service.findShapes(model)[0]?.userPhrase).toContain(
      `rename one of the two in the config, for example \`pets\` to \`pets_v2\` (\`${first}\` and \`${second}\`)`,
    );
  });

  it('accepts one name in different places', () => {
    const pets = resource('pets', { methods: [method('pets')], subresources: [resource('Pets')] });

    expect(subjectsOf([pets], [method('pets'), method('Pets', false)])).toEqual([]);
  });

  it('refuses a name over 200 bytes of UTF-8', () => {
    expect(subjectsOf([resource('a'.repeat(200))])).toEqual([]);
    expect(subjectsOf([resource('a'.repeat(201))])).toHaveLength(1);
    expect(subjectsOf([resource('\u6ce8'.repeat(67))])).toHaveLength(1);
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
