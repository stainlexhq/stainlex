import { readFile } from 'node:fs/promises';

/** The page of the design whose section D lists every route. */
const designPage = new URL(
  '../../../../wiki/07-implementation/phase-4/f50-status-page-design-appendix-v1.md',
  import.meta.url,
);

/** The releases that are built, as the column "From" names them. A route of a later one, or "not built yet", must not be there. */
const builtReleases: readonly string[] = ['Preview'];

/** The screens and the calls of later releases that are built already, by the name the design gives them in "Screen" or "Resource". */
const builtLaterScreens: readonly string[] = [
  'The test email',
  'Subscribers, the queue',
  'Subscribers',
  'Taking a postmortem back',
  'Templates',
  'The import',
  'Telling people of updates made without the admin',
  'Status hub: the list, pasting addresses, the order, the title',
  'Status hub: one page of the list, its logo, its removal',
];

/** One route as the design has it. */
export interface IDesignRoute {
  /** The HTTP method. */
  method: string;
  /** The path, with `<>` for each part that varies. */
  path: string;
  /** Who may open it at least. */
  role: string;
  /** Which limit counts it. */
  limit: string;
  /** What has to come with it. */
  scope: string;
}

/** The cells of one line of a table, by the name of their column. */
type TableRow = ReadonlyMap<string, string>;

/** @returns the path with its varying parts all alike, and with the page's own part of the API written out. */
export function toComparedPath(path: string): string {
  return path.replace(/^P(?=\/)/, '/v1/pages/<>').replace(/<[^>]*>|\{[^}]*\}/g, '<>');
}

/** @returns the cells of a line of a table. */
function splitCells(line: string): string[] {
  return line
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());
}

/** @returns every line of every table of a text, its cells under the names of their columns. */
function readTables(text: string): TableRow[] {
  const rows: TableRow[] = [];
  let columns: string[] | null = null;
  for (const line of text.split('\n')) {
    if (!line.startsWith('|')) {
      columns = null;
    } else if (columns === null) {
      columns = splitCells(line);
    } else if (!line.startsWith('|---')) {
      const cells = splitCells(line);
      rows.push(new Map(columns.map((column, index) => [column, cells[index] ?? ''])));
    }
  }
  return rows;
}

/** @returns the value for a method: a cell may have one for a GET and, after it, another for everything else. */
function pickForMethod(cell: string, method: string): string {
  const [first = '', last = first] = cell.replaceAll('`', '').split(/[;,] /);
  return (method === 'GET' ? first : last).split(' ')[0] ?? '';
}

/** @returns the routes of one line of a table. A limit or a scope that its table does not name is the one for its kind of route. */
function toRoutes(row: TableRow): IDesignRoute[] {
  const isApi = row.has('Calls');
  const cell = row.get('Address') ?? row.get('Route') ?? row.get('Calls') ?? '';
  return [...cell.matchAll(/`([^`]+)`/g)].flatMap(([, text = '']) => {
    const route = /^([A-Z]+(?:, [A-Z]+)*) ((?:P|\/)\S*)$/.exec(text);
    if (route === null) {
      throw new Error(`Section D has a route without its method or its whole address: ${text}`);
    }
    const [, methods = '', path = ''] = route;
    return methods.split(', ').map((method) => ({
      method,
      path: toComparedPath(path),
      role: isApi ? 'apiKey' : pickForMethod(row.get('Role') ?? '', method),
      limit: isApi ? 'api' : pickForMethod(row.get('Limit') ?? 'read, write', method),
      scope: pickForMethod(row.get('Scope') ?? 'session', method),
    }));
  });
}

/** @returns whether the admin has the routes of this line of a table. */
function isBuilt(row: TableRow): boolean {
  return (
    builtReleases.includes(row.get('From') ?? 'Preview') ||
    builtLaterScreens.includes(row.get('Screen') ?? row.get('Resource') ?? '')
  );
}

/**
 * Reads the routes that the admin port must have by now out of the design itself (F50, design appendix §D), so that the
 * page people review and the table that answers cannot drift apart.
 *
 * @returns the routes, in the order of the page.
 */
export async function readDesignRoutes(): Promise<IDesignRoute[]> {
  const page = await readFile(designPage, 'utf8');
  const [, section = ''] = /^## D\. Routes$(.*?)^## E\. /ms.exec(page) ?? [];
  return readTables(section)
    .filter((row) => isBuilt(row) && !row.has('Is'))
    .flatMap(toRoutes);
}
