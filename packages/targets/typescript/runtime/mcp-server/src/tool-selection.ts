import type { ToolFilter } from './endpoint-tools';

/** The kinds of tool the server has: running code, searching the documentation, and one tool for each method. */
export type ToolKind = 'code' | 'docs' | 'endpoints';

/** Which tools a server offers. */
export interface ToolSelection {
  /** The tools to offer, in the order they are listed; empty when every one is turned off. */
  tools: readonly ToolKind[];
  /** Which of the tools for each method to offer. Each filter must let a tool through. */
  toolFilters: readonly ToolFilter[];
}

const toolKinds: readonly ToolKind[] = ['code', 'docs', 'endpoints'];

/** The tools that are offered unless the options say otherwise. */
export const defaultTools: readonly ToolKind[] = ['code', 'docs'];

/** The value that names every kind of tool. It is the only one that brings the tools for each method. */
const allTools = 'all';

/** What the tools for each method are filtered by. Each has a flag, and a `--no-` one that leaves tools out. */
export const filterKinds = ['resource', 'operation', 'tag', 'tool'] as const;

/** The values one flag was given in one place, and what to call that place in a message. */
export interface GivenValues {
  source: string;
  values: readonly string[];
}

/**
 * Applies an HTTP request's query to the server's options: `tools`, `no_tools` and the filters, such as `resource` and
 * `no_resource`. A query can only take tools away: one the operator turned off or filtered out stays so. A filter is
 * refused when there is nothing to filter, because the client would then reach more than it asked for. For the same
 * reason one leaves the code tool out, unless `tools` names it.
 *
 * @throws Error naming the parameter whose value cannot be used.
 */
export function applyQueryOptions<Options extends ToolSelection>(
  options: Options,
  query: URLSearchParams,
): Options {
  const readValues = (source: string): GivenValues => ({
    source,
    values: requireValues(source, query.getAll(source)),
  });
  const readParameter = (source: string): ToolKind[] => readToolKinds(readValues(source));
  const requested = query.has('tools') ? readParameter('tools') : toolKinds;
  const leftOut = query.has('no_tools') ? readParameter('no_tools') : [];
  const selected = selectToolKinds(requested, leftOut);
  const tools = options.tools.filter((kind) => selected.includes(kind));
  const filters = filterKinds.flatMap((kind) =>
    [kind, `no_${kind}`]
      .filter((name) => query.has(name))
      .map((name) => toFilter(kind, name !== kind, readValues(name))),
  );
  const [unused] = filters;
  if (unused !== undefined && !tools.includes('endpoints')) {
    throw new Error(
      `${unused.source}: this server cannot filter by it, as it has no tool for each method here; use tools or no_tools`,
    );
  }
  return {
    ...options,
    tools: leaveCodeOut(tools, filters, query.getAll('tools')),
    toolFilters: [...options.toolFilters, ...filters],
  };
}

/**
 * Leaves the code tool out when tools are filtered and it was not asked for by its own name. Code can call any method, so
 * who filters some out must not find that the model can still reach them.
 */
export function leaveCodeOut(
  tools: readonly ToolKind[],
  filters: readonly ToolFilter[],
  requested: readonly string[] = [],
): readonly ToolKind[] {
  const isKept = filters.length === 0 || splitNames(requested).includes('code');
  return isKept ? tools : tools.filter((kind) => kind !== 'code');
}

/** Makes a filter of the values it was given. */
export function toFilter(
  kind: ToolFilter['kind'],
  isExclusion: boolean,
  { source, values }: GivenValues,
): ToolFilter {
  const names = splitNames(values);
  if (names.length === 0) {
    throw new Error(`${source}: the option needs a value`);
  }
  if (kind === 'operation' && names.some((name) => name !== 'read' && name !== 'write')) {
    throw new Error(`${source}: use read or write`);
  }
  return { kind, isExclusion, values: names, source };
}

/** Refuses values that came out empty: what was meant, perhaps a restriction, cannot be known. */
export function requireValues(source: string, values: readonly string[]): readonly string[] {
  if (values.length === 0 || values.some((value) => value.trim() === '')) {
    throw new Error(`${source}: the option needs a value`);
  }
  return values;
}

/** Reads names of kinds of tools, separate or joined with commas. */
export function readToolKinds({ source, values }: GivenValues): ToolKind[] {
  return splitNames(values).flatMap((name) => {
    const kinds = name === allTools ? toolKinds : defaultTools.filter((kind) => kind === name);
    if (kinds.length === 0) {
      throw new Error(`${source}: use ${allTools}, ${defaultTools.join(' or ')}`);
    }
    return kinds;
  });
}

/** Splits values that are joined with commas. */
export function splitNames(values: readonly string[]): string[] {
  return values
    .flatMap((value) => value.split(','))
    .map((name) => name.trim())
    .filter((name) => name !== '');
}

/** Keeps the requested tools that are not left out, in one order whatever order they were asked for in. */
export function selectToolKinds(
  requested: readonly ToolKind[],
  leftOut: readonly ToolKind[],
): readonly ToolKind[] {
  return toolKinds.filter((kind) => requested.includes(kind) && !leftOut.includes(kind));
}
