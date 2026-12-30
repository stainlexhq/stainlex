import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IOpenRoute } from '../interfaces/i-route.js';
import { RouteTableService } from './route-table.service.js';

const packageDirectory = fileURLToPath(new URL('../..', import.meta.url)).replaceAll('\\', '/');
const routeFile = `${packageDirectory}src/services/route-under-test.ts`;

/**
 * Compiles one route under the options of the package, as the build does. The file is never on the disk.
 *
 * @param fields - the fields of the route, but for its path and what it does.
 * @returns the compiler's messages.
 */
function compileRoute(fields: string): string[] {
  const { config } = ts.readConfigFile(`${packageDirectory}tsconfig.json`, (path) =>
    ts.sys.readFile(path),
  ) as { config: object };
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, packageDirectory);
  const source = `
    import { MemberRole } from '../enums/member-role.enum.js';
    import { RouteLimit } from '../enums/route-limit.enum.js';
    import { RouteScope } from '../enums/route-scope.enum.js';
    import type { Route } from '../interfaces/i-route.js';
    void [MemberRole, RouteLimit, RouteScope];
    export const route: Route = { path: '/log', handle: () => new Response(), ${fields} };`;
  const host = ts.createCompilerHost(options);
  const getSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (path, ...rest): ts.SourceFile | undefined =>
    path === routeFile
      ? ts.createSourceFile(path, source, ts.ScriptTarget.ES2024)
      : getSourceFile(path, ...rest);
  const program = ts.createProgram([routeFile], options, host);
  return ts
    .getPreEmitDiagnostics(program, program.getSourceFile(routeFile))
    .map(({ messageText }) => ts.flattenDiagnosticMessageText(messageText, '\n'));
}

const wholeScreen =
  "method: 'GET', role: MemberRole.viewer, limit: RouteLimit.read, scope: RouteScope.session";

function createOpenRoute(method: IOpenRoute['method'], path: string): IOpenRoute {
  return {
    method,
    path,
    role: 'none',
    limit: RouteLimit.open,
    scope: RouteScope.none,
    handle: () => new Response(path),
  };
}

describe('RouteTableService (F50, task 1745)', () => {
  it('fails the build for a route with no role', () => {
    expect(compileRoute(wholeScreen)).toEqual([]);
    expect(compileRoute(wholeScreen.replace('role: MemberRole.viewer, ', ''))).toEqual([
      expect.stringContaining("'role' is missing"),
    ]);
  });

  it('fails the build for a route with no limit or scope', () => {
    expect(compileRoute(wholeScreen.replace('limit: RouteLimit.read, ', ''))).toEqual([
      expect.stringContaining("'limit' is missing"),
    ]);
    expect(compileRoute(wholeScreen.replace(', scope: RouteScope.session', ''))).toEqual([
      expect.stringContaining("'scope' is missing"),
    ]);
  });

  it('fails the build for a post that does not say whether it needs a recent sign-in', () => {
    const wholePost =
      "method: 'POST', role: MemberRole.owner, limit: RouteLimit.write, scope: RouteScope.session";

    expect(compileRoute(`${wholePost}, isRecentSignInNeeded: true`)).toEqual([]);
    expect(compileRoute(wholePost)).toEqual([
      expect.stringContaining("'isRecentSignInNeeded' is missing"),
    ]);
  });

  it('fails the build for a role, a limit and a scope that do not belong together', () => {
    const wrongRoutes = [
      wholeScreen.replace('MemberRole.viewer', "'none'"),
      wholeScreen.replace('RouteScope.session', 'RouteScope.none'),
      wholeScreen.replace("'GET'", "'POST'"),
      "method: 'GET', role: 'apiKey', limit: RouteLimit.open, scope: RouteScope.read",
    ];

    for (const fields of wrongRoutes) {
      expect(compileRoute(fields)).toHaveLength(1);
    }
  });

  it('prefers a word to a part that varies, and gives the values decoded', () => {
    const table = new RouteTableService([
      createOpenRoute('GET', '/incidents/<id>'),
      createOpenRoute('POST', '/incidents/<id>'),
      createOpenRoute('GET', '/incidents/new'),
    ]);

    expect(table.findRoutes('/incidents/new')?.routes.map(({ path }) => path)).toEqual([
      '/incidents/new',
    ]);
    const match = table.findRoutes('/incidents/a%20b');
    expect(match?.routes.map(({ method }) => method)).toEqual(['GET', 'POST']);
    expect(match?.parameters.get('id')).toBe('a b');
  });

  it('knows no address that is longer, shorter, in capitals or badly encoded', () => {
    const table = new RouteTableService([createOpenRoute('GET', '/incidents/<id>.<ext>')]);

    expect(table.findRoutes('/incidents/1.x')).not.toBeNull();
    for (const path of ['/incidents', '/incidents/1.x/', '/Incidents/1.x', '/incidents/1x']) {
      expect(table.findRoutes(path)).toBeNull();
    }
    expect(table.findRoutes('/incidents/%zz.x')).toBeNull();
  });

  it('refuses two routes that answer the same requests', () => {
    const routes = [
      createOpenRoute('GET', '/incidents/<id>'),
      createOpenRoute('GET', '/incidents/<key>'),
    ];

    expect(() => new RouteTableService(routes)).toThrow('Two routes answer GET /incidents/<key>.');
  });
});
