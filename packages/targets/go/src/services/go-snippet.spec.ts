import { fileURLToPath } from 'node:url';

import { ModelNamingService, type ISdkModel } from '@stainlex/sdk-model';
import type { ICodeSnippetSet } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import { createGoModule } from '../go.module.js';
import { buildShapeModel, toShapeGoTarget } from '../test-support/go-shape-sdk.spec-support.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/snippets/', import.meta.url),
);
const { codeSnippetService } = createGoModule(new ModelNamingService());
const readmeTargetsDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/readme-targets/', import.meta.url),
);
let model: ISdkModel;

beforeAll(async () => {
  model = await buildFixtureModel(fixtureDirectory, ['go']);
});

/** Renders every method's snippets, keyed by its dotted path. */
function renderEveryMethod(): Record<string, ICodeSnippetSet | null> {
  return Object.fromEntries(
    model.resources.flatMap((resource) =>
      resource.methods.map((method) => [
        `${resource.name}.${method.name}`,
        codeSnippetService.renderMethodSnippets(model, { resourcePath: [resource.name], method }),
      ]),
    ),
  );
}

describe('the Go snippets (M8 task 715)', () => {
  it('writes a whole program per method: a list, a create with a body, a page and a stream', () => {
    expect(renderEveryMethod()).toMatchSnapshot();
  });

  it('raises Test/ValueOmitted for a value the Go call cannot write, never a bare null', async () => {
    const readmeModel = await buildFixtureModel(readmeTargetsDirectory, ['go']);
    const cards = readmeModel.resources.find(({ name }) => name === 'cards');
    const replace = cards?.methods.find(({ name }) => name === 'replace');
    if (replace === undefined) {
      throw new Error('no method cards.replace');
    }
    const snippets = codeSnippetService.renderMethodSnippets(readmeModel, {
      resourcePath: ['cards'],
      method: replace,
    });

    expect(snippets?.defaultSnippet).toBeNull();
    expect(snippets?.warnings.map(({ code }) => code)).toContain('Test/ValueOmitted');
    expect(snippets?.warnings.map(({ description }) => description).join('\n')).toContain(
      'method cards.replace: the snippet is not written, because card is',
    );
  });

  it('imports the option package only when the client is constructed with an option (R-E)', () => {
    const orders = model.resources.find(({ name }) => name === 'orders');
    const programsOf = (sdkModel: ISdkModel): string[] =>
      (orders?.methods ?? []).flatMap(
        (method) =>
          codeSnippetService.renderMethodSnippets(sdkModel, { resourcePath: ['orders'], method })
            ?.defaultSnippet ?? [],
      );
    const withoutOptions = programsOf({ ...model, client: { ...model.client, options: [] } });

    expect(withoutOptions.length).toBeGreaterThan(0);
    for (const program of withoutOptions) {
      expect(program).toContain('.NewClient()');
      expect(program).not.toContain('/option"');
    }
    expect(programsOf(model).every((program) => program.includes('/option"'))).toBe(true);
  });

  it('writes the call of a method v2 has only as a stream and a loop over its events, though no streaming block names it (R-J)', async () => {
    const spec = `openapi: 3.0.3
info: { title: Petstore, version: 1.0.0 }
paths:
  /builds/{id}/events:
    get:
      parameters:
        - { name: id, in: path, required: true, schema: { type: string } }
        - { name: follow, in: query, required: true, schema: { type: boolean } }
      responses:
        '200': { description: ok, content: { text/event-stream: { schema: { type: string } } } }
`;
    const config = `organization: { name: petstore }
environments: { production: https://api.petstore.example }
resources:
  builds:
    methods:
      events: get /builds/{id}/events
`;
    const buildsModel = await buildShapeModel(spec, `${config}${toShapeGoTarget(GoSurface.v2)}`);

    const snippets = (buildsModel.resources[0]?.methods ?? []).map((method) =>
      codeSnippetService.renderMethodSnippets(buildsModel, { resourcePath: ['builds'], method }),
    );

    expect(snippets).toHaveLength(1);
    expect(snippets[0]?.warnings).toEqual([]);
    expect(snippets[0]?.defaultSnippet).toMatchInlineSnapshot(`
      "package main

      import (
      	"context"
      	"fmt"

      	"example.invalid/petstore-go"
      )

      func main() {
      	client := petstore.NewClient()
      	stream := client.Builds.EventsStreaming(
      		context.TODO(),
      		"id",
      		petstore.BuildEventsParams{
      			Follow: true,
      		},
      	)
      	for stream.Next() {
      		event := stream.Current()
      		fmt.Printf("%+v\\n", event)
      	}
      	if err := stream.Err(); err != nil {
      		panic(err.Error())
      	}
      }"
    `);
  });

  it('keeps the note for the client’s own method, which the README form does not call', () => {
    const method = model.resources[0]?.methods[0];
    if (method === undefined) {
      throw new Error('the snippets fixture has no method');
    }
    const snippets = codeSnippetService.renderMethodSnippets(model, { resourcePath: [], method });

    expect(snippets?.defaultSnippet).toBeNull();
    expect(snippets?.warnings.map(({ code }) => code)).toEqual(['Unsupported/ReadmeBlockOmitted']);
  });

  it('writes the same snippets on a second run (P3)', () => {
    expect(renderEveryMethod()).toEqual(renderEveryMethod());
  });
});
