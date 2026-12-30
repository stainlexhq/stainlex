import { RouteDeclaredTwiceException } from '../exceptions/route-declared-twice.exception.js';
import type { IRouteMatch } from '../interfaces/i-route-match.js';
import type { Route } from '../interfaces/i-route.js';

/** A part of a path that varies, such as `<id>`. */
const parameterPattern = /<([A-Za-z]+)>/g;

/** Sorts after every character of an address, so a word goes before a part that varies: `/incidents/new` before `<id>`. */
const lastCharacter = '\uffff';

/** @returns the path with its varying parts all alike, to compare and to sort paths by. */
function toPathShape(path: string): string {
  return path.replace(parameterPattern, lastCharacter);
}

/**
 * @returns an expression that a whole path of a request must match; a varying part never spans a `/`. An address of the API
 *   may end in `.json`, as those in Statuspage's reference do (https://developer.statuspage.io/, retrieved 2026-12-29).
 */
function toPathExpression({ path, role }: Route): RegExp {
  const expression = path
    .replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)
    .replace(parameterPattern, '(?<$1>[^/]+?)');
  return new RegExp(`^${expression}${role === 'apiKey' ? String.raw`(?:\.json)?` : ''}$`);
}

/**
 * The one table of what a listener answers (F50, design part 1 §3 and appendix §D): plain data, so that a test can walk it.
 * What is not in it does not exist.
 */
export class RouteTableService {
  /** Every route, sorted by its path. */
  readonly routes: readonly Route[];

  private readonly expressions: ReadonlyMap<string, RegExp>;

  /** @param routes - every route of the listener; two that answer the same requests are refused. */
  constructor(routes: readonly Route[]) {
    const seen = new Set<string>();
    for (const { method, path } of routes) {
      const key = `${method} ${toPathShape(path)}`;
      if (seen.has(key)) {
        throw new RouteDeclaredTwiceException(method, path);
      }
      seen.add(key);
    }
    this.routes = routes.toSorted((left, right) =>
      toPathShape(left.path) < toPathShape(right.path) ? -1 : 1,
    );
    this.expressions = new Map(routes.map((route) => [route.path, toPathExpression(route)]));
  }

  /**
   * Finds the routes for the path of a request.
   *
   * @param path - the path as the address has it, still encoded.
   * @returns the routes with that path and its values; `null` when the table has none, or the path is not well encoded.
   */
  findRoutes(path: string): IRouteMatch | null {
    for (const { path: routePath } of this.routes) {
      const groups = this.expressions.get(routePath)?.exec(path);
      if (groups !== null && groups !== undefined) {
        const parameters = this.decodeParameters(groups.groups ?? {});
        const shape = toPathShape(routePath);
        const routes = this.routes.filter((route) => toPathShape(route.path) === shape);
        return parameters === null ? null : { routes, parameters };
      }
    }
    return null;
  }

  /** @returns the values of a path, decoded; `null` when one is not well encoded. */
  private decodeParameters(groups: Record<string, string>): ReadonlyMap<string, string> | null {
    try {
      return new Map(
        Object.entries(groups).map(([name, value]) => [name, decodeURIComponent(value)]),
      );
    } catch {
      return null;
    }
  }
}
