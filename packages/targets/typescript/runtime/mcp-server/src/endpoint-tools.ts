import { endpointLimits } from './endpoint-limits.js';

/** A JSON Schema, as `endpoint-tools.json` holds it. */
export type JsonSchema = Record<string, unknown>;

/** The input schema of a tool, which is always one object. */
export interface InputSchema extends JsonSchema {
  type: 'object';
}

/** One tool that calls one method of the SDK, as `endpoint-tools.json` holds it. */
export interface EndpointTool {
  name: string;
  /** The dotted name of the method it calls, such as `users.messages.list`. */
  method: string;
  /** The dotted name of the method's resource, or `$client` for a method of the client itself. */
  resource: string;
  operation: 'read' | 'write';
  tags: readonly string[];
  description: string;
  /** What the tool does, for the client to show. They grant and forbid nothing. */
  annotations: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean };
  inputSchema: InputSchema;
  /** The inputs the method takes as arguments of their own, in order. */
  positional: readonly string[];
  /** Whether the method takes an object with the other inputs after them. */
  hasParams: boolean;
  /** The field of that object for each input whose name differs from it. */
  renamed: Readonly<Record<string, string>>;
  /** The input whose fields stand in that object themselves, if there is one. */
  spread: string | null;
  /** Where the input holds a file: the names that lead to it, `*` for each item of a list or a map. */
  files: ReadonlyArray<readonly string[]>;
}

/** The content of `endpoint-tools.json`. */
export interface EndpointToolFile {
  /** The models that the input schemas refer to, each once, by name. */
  models: Readonly<Record<string, JsonSchema>>;
  tools: readonly EndpointTool[];
}

/** One `--resource`, `--operation`, `--tag` or `--tool`, or its `--no-` form. */
export interface ToolFilter {
  kind: 'resource' | 'operation' | 'tag' | 'tool';
  /** Whether it takes the tools away that it matches, instead of leaving them alone. */
  isExclusion: boolean;
  values: readonly string[];
  /** What it was called where it was given. */
  source: string;
}

/** Where a schema refers to a model. */
const modelReferencePrefix = '#/$defs/';

/**
 * Keeps the tools that every filter lets through. One filter lets a tool through when any of its values matches, and an
 * exclusion when none does, so an exclusion always wins and a further filter never adds a tool.
 */
export function filterTools(
  tools: readonly EndpointTool[],
  filters: readonly ToolFilter[],
): readonly EndpointTool[] {
  return tools.filter((tool) =>
    filters.every(
      ({ kind, values, isExclusion }) =>
        values.some((value) => matchesTool(tool, kind, value)) !== isExclusion,
    ),
  );
}

/** Says that filters leave no tool. It names them, and not their values, which may be anything. */
export function describeNoMatch(filters: readonly ToolFilter[]): string {
  return `No tools match the provided filters. Change or remove ${filters.map(({ source }) => source).join(', ')}.`;
}

/** Describes each filter with a value that matches no tool at all. A slip in an exclusion would show nowhere else. */
export function describeUnmatchedFilters(
  tools: readonly EndpointTool[],
  filters: readonly ToolFilter[],
): string[] {
  return filters.flatMap(({ kind, values, source, isExclusion }) =>
    values
      .map((value, index) => ({ value, place: index + 1 }))
      .filter(({ value }) => !tools.some((tool) => matchesTool(tool, kind, value)))
      .map(
        ({ place }) =>
          `${source}: value ${place} matches no tool, so it ${isExclusion ? 'leaves none out' : 'adds none'}.`,
      ),
  );
}

function matchesTool(tool: EndpointTool, kind: ToolFilter['kind'], value: string): boolean {
  if (kind === 'resource') {
    // A resource brings those below it, and may be spelled as the SDK or as the configuration does.
    const [resource, wanted] = [toComparable(tool.resource), toComparable(value)];
    return resource === wanted || resource.startsWith(`${wanted}.`);
  }
  if (kind === 'tag') {
    return tool.tags.includes(value);
  }
  return (kind === 'tool' ? tool.name : tool.operation) === value;
}

function toComparable(name: string): string {
  return name.toLowerCase().replace(/[_-]/g, '');
}

/** A model, with what is needed to add it to a tool. */
interface Definition {
  schema: JsonSchema;
  size: number;
  references: readonly string[];
}

/**
 * Gives each tool's input schema the models it refers to, directly and through other models.
 *
 * The schema of a tool stands alone, so a model is repeated in each tool that uses it. The models of one tool are
 * limited, nearest first; one beyond the limit accepts any value and says so, and the API judges that value.
 */
export function completeSchemas({ models, tools }: EndpointToolFile): EndpointTool[] {
  const definitions = new Map(
    Object.entries(models).map(([name, schema]): [string, Definition] => [
      name,
      { schema, size: JSON.stringify(schema).length, references: findReferences(schema) },
    ]),
  );
  return tools.map((tool) => ({ ...tool, inputSchema: addDefinitions(tool.inputSchema, definitions) }));
}

function addDefinitions(schema: InputSchema, definitions: ReadonlyMap<string, Definition>): InputSchema {
  const names = new Set(findReferences(schema));
  if (names.size === 0) {
    return schema;
  }
  const added: Record<string, JsonSchema> = {};
  let room = endpointLimits.definitionCharacters;
  // The loop also reaches the names that are added during it, so it goes from the nearest models outwards.
  for (const name of names) {
    const definition = definitions.get(name);
    if (definition === undefined || definition.size > room) {
      added[name] = { description: `${name}: its fields are left out here, to keep this tool short.` };
      continue;
    }
    room -= definition.size;
    added[name] = definition.schema;
    for (const reference of definition.references) {
      names.add(reference);
    }
  }
  return { ...schema, $defs: added };
}

/** Lists the models a schema refers to, each once. */
function findReferences(schema: unknown): string[] {
  const names = new Set<string>();
  const visit = (value: unknown): void => {
    if (typeof value !== 'object' || value === null) {
      return;
    }
    for (const [key, child] of Object.entries(value)) {
      if (key === '$ref' && typeof child === 'string' && child.startsWith(modelReferencePrefix)) {
        names.add(child.slice(modelReferencePrefix.length));
      } else {
        visit(child);
      }
    }
  };
  visit(schema);
  return [...names];
}
