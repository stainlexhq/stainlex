import { describe, expect, it } from 'vitest';

import { locateModels } from '../../runtime/lib/model-locations.js';
import { buildResource, buildSdkJson } from '../test-support/docs-sdk-json.spec-support.js';

describe('locateModels (M20 task 1549)', () => {
  it('finds each model on the page of its resource, with an id safe in a URL and unique on the page', () => {
    const toys = {
      ...buildResource('pets.toys', []),
      models: Object.fromEntries(
        ['Toy', 'toy', 'big "toy"><b>'].map((name) => [
          name,
          { name, title: name, stainlessPath: `(resource) pets.toys > (model) ${name}` },
        ]),
      ),
    };
    const locations = locateModels(
      buildSdkJson([buildResource('pets', ['list'], [toys])], ['http']),
    );
    expect([...locations.entries()]).toEqual([
      [
        '(resource) pets.toys > (model) Toy',
        { resourceNames: ['pets', 'toys'], anchor: 'model-toy' },
      ],
      [
        '(resource) pets.toys > (model) toy',
        { resourceNames: ['pets', 'toys'], anchor: 'model-toy-2' },
      ],
      [
        '(resource) pets.toys > (model) big "toy"><b>',
        { resourceNames: ['pets', 'toys'], anchor: 'model-big-toy-b' },
      ],
    ]);
  });
});
