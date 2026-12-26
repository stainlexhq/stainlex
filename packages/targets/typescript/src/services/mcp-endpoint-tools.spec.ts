import { describe, expect, it } from 'vitest';

import {
  completeSchemas,
  describeNoMatch,
  describeUnmatchedFilters,
  type EndpointTool,
  type EndpointToolFile,
  filterTools,
  type JsonSchema,
  type ToolFilter,
} from '../../runtime/mcp-server/src/endpoint-tools.js';
import {
  createCallPolicy,
  isCallable,
  type McpMethod,
} from '../../runtime/mcp-server/src/methods-resolver.js';

/** Which of the MCP server's endpoint tools are offered, and what their schemas hold (F31, D199, M9 task 770). */

/** Builds a tool of a resource; one whose name starts with `list` reads, and any other writes. */
function buildTool(name: string, resource: string, tags: readonly string[] = []): EndpointTool {
  return {
    name,
    method: `${resource}.${name}`,
    resource,
    operation: name.startsWith('list') ? 'read' : 'write',
    tags,
    description: name,
    annotations: {},
    inputSchema: { type: 'object' },
    positional: [],
    hasParams: false,
    renamed: {},
    spread: null,
    files: [],
  };
}

const tools = [
  buildTool('list_users', 'users', ['people']),
  buildTool('create_users', 'users', ['people', 'admin']),
  buildTool('list_users_messages', 'users.messages', ['mail']),
  buildTool('list_users_groups', 'users_groups', ['admin']),
];

/** Builds a filter; one whose name starts with `no-` excludes. */
function buildFilter(name: string, ...values: string[]): ToolFilter {
  const kind = name.replace(/^no-/u, '') as ToolFilter['kind'];
  return { kind, isExclusion: name !== kind, values, source: `--${name}` };
}

const select = (...filters: ToolFilter[]): string[] =>
  filterTools(tools, filters).map(({ name }) => name);

describe('filterTools (F31, D199, M9 task 770)', () => {
  it('filters by --tag and --no-resource', () => {
    expect(
      select(buildFilter('tag', 'people', 'mail'), buildFilter('no-resource', 'users.messages')),
    ).toEqual(['list_users', 'create_users']);
  });

  it('takes a resource with those below it, in either spelling, and not one that starts alike', () => {
    expect(select(buildFilter('resource', 'users'))).toEqual([
      'list_users',
      'create_users',
      'list_users_messages',
    ]);
    expect(select(buildFilter('resource', 'usersGroups'))).toEqual(['list_users_groups']);
  });

  it('filters by operation and by tool, and needs every filter to match', () => {
    expect(select(buildFilter('operation', 'write'))).toEqual(['create_users']);
    expect(select(buildFilter('tool', 'list_users'), buildFilter('operation', 'write'))).toEqual(
      [],
    );
  });

  it('lets an exclusion win over what asks for the same tool', () => {
    expect(select(buildFilter('tool', 'create_users'), buildFilter('no-tag', 'admin'))).toEqual([]);
  });

  it('names a filter that leaves nothing and a value that matches nothing, never the value', () => {
    const filter = buildFilter('no-tag', 'people', 'sk-secret');

    expect(describeNoMatch([filter])).toBe(
      'No tools match the provided filters. Change or remove --no-tag.',
    );
    expect(describeUnmatchedFilters(tools, [filter])).toEqual([
      '--no-tag: value 2 matches no tool, so it leaves none out.',
    ]);
  });
});

describe('completeSchemas (F31, D199, M9 task 770)', () => {
  const refer = (name: string): JsonSchema => ({ $ref: `#/$defs/${name}` });
  const complete = (models: EndpointToolFile['models'], first: string): unknown => {
    const inputSchema = { type: 'object' as const, properties: { first: refer(first) } };
    const [tool] = completeSchemas({ models, tools: [{ ...buildTool('a', 'b'), inputSchema }] });
    return tool?.inputSchema.$defs;
  };

  it('adds the models a tool reaches, a recursive one once, and no other', () => {
    const models = {
      Tree: { type: 'object', properties: { next: refer('Tree'), leaf: refer('Leaf') } },
      Leaf: { type: 'string' },
      Other: { type: 'string' },
    };

    expect(complete(models, 'Tree')).toEqual({ Tree: models.Tree, Leaf: models.Leaf });
  });

  it('limits what the models of one tool weigh, the nearest first', () => {
    const chain: Record<string, JsonSchema> = Object.fromEntries(
      Array.from({ length: 50 }, (_, index) => [
        `M${String(index)}`,
        {
          description: 'x'.repeat(1000),
          properties: { next: refer(`M${String(index + 1)}`) },
        },
      ]),
    );
    const added = complete(chain, 'M0') as Record<string, JsonSchema>;

    expect(JSON.stringify(added).length).toBeLessThan(17_000);
    expect(added.M0).toEqual(chain.M0);
    expect(Object.values(added).at(-1)?.description).toContain('left out');
  });
});

describe('isCallable over many methods (F31, D199, M9 task 770)', () => {
  it('compares the request of each to few of the others', () => {
    const methods = Array.from({ length: 4000 }, (_, index): McpMethod => {
      const name = `things${String(index)}.retrieve`;
      const httpPath = `/things${String(index)}/{id}`;
      return { callName: `client.${name}`, name, httpMethod: 'get', httpPath, isExposed: true };
    });
    const policy = createCallPolicy(methods, { allowHttpGets: true });
    const startedAt = performance.now();
    const callable = methods.filter((method) => isCallable(policy, method));

    expect(callable).toHaveLength(methods.length);
    // Comparing every request to every template takes 160 million comparisons, which is far above this.
    expect(performance.now() - startedAt).toBeLessThan(3000);
  });
});
