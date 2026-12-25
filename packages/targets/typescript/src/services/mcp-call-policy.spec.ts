import { describe, expect, it } from 'vitest';

import {
  createCallPolicy,
  describeUnmatchedPatterns,
  mergePermissions,
  type McpMethod,
  type MethodPermissions,
} from '../../runtime/mcp-server/src/methods-resolver.js';

/** The policy template the code tool's pre-check (M9 task 747) and its gate (778) both ask (F31, R49). */

const toMethod = (name: string, httpMethod: string, isExposed = true): McpMethod => ({
  callName: `client.${name}`,
  name,
  httpMethod,
  httpPath: `/${name}`,
  isExposed,
});

const list = toMethod('users.list', 'get');
const create = toMethod('users.create', 'post');
const remove = toMethod('accountHolders.delete', 'delete');
const rotate = toMethod('secrets.rotate', 'post', false);
const openMethods = [list, create, remove];
const methods = [...openMethods, rotate];

const allow = (permissions: MethodPermissions, table = methods): string[] =>
  createCallPolicy(table, permissions).allowedMethods.map(({ name }) => name);

describe('createCallPolicy', () => {
  it('allows every exposed method when no permission is set', () => {
    expect(allow({})).toEqual(['users.list', 'users.create', 'accountHolders.delete']);
  });

  it('resolves GET-only plus allowed minus blocked', () => {
    const permissions = {
      allowHttpGets: true,
      allowedMethods: ['create$', '^accountHolders'],
      blockedMethods: ['delete'],
    };

    expect(allow(permissions)).toEqual(['users.list', 'users.create']);
  });

  it('matches patterns unanchored and case-sensitively', () => {
    expect(allow({ allowedMethods: ['Holders'] })).toEqual(['accountHolders.delete']);
    expect(allow({ allowedMethods: ['holders'] })).toEqual([]);
  });

  it('allows only the methods named when the GETs are explicitly not allowed, and none when none is', () => {
    expect(allow({ allowHttpGets: false })).toEqual([]);
    expect(allow({ allowHttpGets: false, allowedMethods: ['^users'] })).toEqual([
      'users.list',
      'users.create',
    ]);
    expect(
      allow({ allowHttpGets: false, allowedMethods: ['^users'], blockedMethods: ['list'] }),
    ).toEqual(['users.create']);
  });

  it('allows nothing by an empty pattern, which would match every name, and says so', () => {
    expect(allow({ allowedMethods: ['', ' '] })).toEqual([]);
    expect(allow({ blockedMethods: [''] })).toEqual([]);
    expect(describeUnmatchedPatterns(methods, { allowedMethods: [''] })).toEqual([
      expect.stringContaining('allows nothing'),
    ]);
  });

  it('allows nothing for an empty allowed list', () => {
    expect(allow({ allowedMethods: [] })).toEqual([]);
  });

  it.each<MethodPermissions>([
    {},
    { allowHttpGets: true },
    { allowedMethods: ['.'] },
    { allowedMethods: ['^secrets\\.rotate$'] },
    { blockedMethods: ['users'] },
  ])('always refuses a hidden method, whatever the permissions: %j', (permissions) => {
    const policy = createCallPolicy(methods, permissions);

    expect(policy.mayRun('post', rotate.httpPath)).toBe(false);
    expect(policy.refusedMethods).toContain(rotate);
  });

  it('answers for each request exactly as its two lists do', () => {
    const policy = createCallPolicy(methods, { blockedMethods: ['delete'] });

    for (const method of methods) {
      const mayRun = policy.mayRun(method.httpMethod.toUpperCase(), method.httpPath);

      expect(mayRun).toBe(policy.allowedMethods.includes(method));
      expect(mayRun).toBe(!policy.refusedMethods.includes(method));
    }
  });

  it('lets a request run when one of the methods with its template may', () => {
    const alias = { ...toMethod('users.fetch', 'get', false), httpPath: list.httpPath };
    const policy = createCallPolicy([list, alias], {});

    expect(policy.mayRun('get', list.httpPath)).toBe(true);
    expect(policy.refusedMethods).toEqual([alias]);
  });

  it.each<[string, McpMethod[], MethodPermissions, boolean]>([
    ['nothing is restricted', openMethods, {}, true],
    ['a method is hidden', methods, {}, false],
    ['GETs are allowed', openMethods, { allowHttpGets: true }, false],
    ['GETs are not allowed', openMethods, { allowHttpGets: false }, false],
    ['methods are allowed', openMethods, { allowedMethods: ['.'] }, false],
    ['a block pattern matches nothing', openMethods, { blockedMethods: ['nope'] }, false],
  ])('judges a call that matches no method when %s', (_case, table, permissions, mayRun) => {
    expect(createCallPolicy(table, permissions).mayRun('get', '/unknown')).toBe(mayRun);
  });
});

describe('the request matcher', () => {
  const toRoute = (name: string, httpPath: string, isExposed = true): McpMethod => ({
    ...toMethod(name, 'get', isExposed),
    httpPath,
  });
  const retrieve = toRoute('users.retrieve', '/users/{id}');
  const exportAll = toRoute('users.export', '/users/export');
  const hiddenExport = toRoute('users.export', '/users/export', false);

  it.each<[string, McpMethod[], MethodPermissions]>([
    ['blocked', [retrieve, exportAll], { blockedMethods: ['export'] }],
    ['hidden', [retrieve, hiddenExport], {}],
    ['not allowed', [retrieve, exportAll], { allowedMethods: ['retrieve'] }],
  ])('keeps a %s method out of reach of a wider template', (_case, table, permissions) => {
    for (const routes of [table, table.toReversed()]) {
      const policy = createCallPolicy(routes, permissions);

      expect(policy.mayRun('get', '/users/export')).toBe(false);
      expect(policy.mayRun('get', '/users/ex%70ort?x=1')).toBe(false);
      expect(policy.mayRun('get', '/users/EXPORT')).toBe(false);
      expect(policy.mayRun('get', '/users/42')).toBe(true);
    }
  });

  it('lets the narrower template run when the wider one is blocked, spelled as it is only', () => {
    const policy = createCallPolicy([retrieve, exportAll], { blockedMethods: ['retrieve'] });

    expect(policy.mayRun('get', '/users/export')).toBe(true);
    expect(policy.mayRun('get', '/users/Export')).toBe(false);
    expect(policy.mayRun('get', '/users/42')).toBe(false);
  });

  it('compares templates segment by segment, from the left', () => {
    const table = [toRoute('left', '/a/{x}/{y}'), toRoute('right', '/{x}/b/c')];

    expect(createCallPolicy(table, { blockedMethods: ['right'] }).mayRun('get', '/a/b/c')).toBe(
      true,
    );
    expect(createCallPolicy(table, { blockedMethods: ['left'] }).mayRun('get', '/a/b/c')).toBe(
      false,
    );
  });

  it('needs both when two templates are equally specific', () => {
    const table = [
      toRoute('byName', '/files/{name}.json'),
      toRoute('byKind', '/files/list.{kind}'),
    ];

    expect(
      createCallPolicy(table, { allowedMethods: ['by'] }).mayRun('get', '/files/list.json'),
    ).toBe(true);
    for (const blocked of ['byName', 'byKind']) {
      const policy = createCallPolicy(table, { blockedMethods: [blocked] });

      expect(policy.mayRun('get', '/files/list.json')).toBe(false);
    }
    // Part text, part parameter: narrower than a parameter alone.
    const wide = [...table, toRoute('any', '/files/{id}')];
    expect(createCallPolicy(wide, { blockedMethods: ['any'] }).mayRun('get', '/files/a.json')).toBe(
      true,
    );
  });

  it('matches a template with a query or a final slash, and only that slash', () => {
    const table = [toRoute('beta', '/beta?beta=true'), toRoute('slashed', '/slashed/')];
    const policy = createCallPolicy(table, { allowedMethods: ['.'] });

    expect(policy.mayRun('get', '/beta?beta=true')).toBe(true);
    expect(policy.mayRun('get', '/slashed/')).toBe(true);
    expect(policy.mayRun('get', '/slashed')).toBe(false);
    expect(policy.mayRun('get', '/beta/')).toBe(false);
  });

  it.each([
    '/users/a%2F.',
    '/users/%2e%2e%2Fwipe',
    '/users/a%252Fb',
    '/users/a%252fb',
    '/users/a%2f..%2fwipe',
    '/users/a%5Cb',
    '/users/a\\b',
    '/users/..',
    '/users/%2e%2E',
    '/users/./42',
    '/users//42',
    '//users/42',
    '/users/%2565xport',
    '/users/%zz',
    '/users/a%00',
    '/users/export;v=1',
    '/users/42#x',
    'users/42',
    '',
  ])('refuses the path %j, even when nothing is restricted', (path) => {
    expect(createCallPolicy([retrieve], {}).mayRun('get', path)).toBe(false);
  });

  describe('an encoded slash', () => {
    const file = toRoute('files.retrieve', '/files/{path}');
    const userExport = toRoute('users.exportOne', '/users/{id}/export');
    const cards = toRoute('users.cards', '/users/{id}/cards');
    const table = [file, retrieve, exportAll, userExport, cards];

    it.each<[string, MethodPermissions, boolean]>([
      // Part of an ID.
      ['/files/a%2Fb.txt', { allowedMethods: ['files'] }, true],
      ['/files/a%2fb.txt', { blockedMethods: ['users'] }, true],
      ['/files/a%2Fb.txt', {}, true],
      ['/files/a%2Fb.txt', { blockedMethods: ['files'] }, false],
      // Read as slashes, a blocked method: some servers do, so the call is refused.
      ['/users/7%2Fexport', { allowedMethods: ['users'], blockedMethods: ['exportOne'] }, false],
      ['/users/7%2fEXPORT', { blockedMethods: ['exportOne'] }, false],
      ['/users/7%2F%2Fexport', { blockedMethods: ['exportOne'] }, false],
      ['/users/7%2Fexport%2F', { blockedMethods: ['exportOne'] }, false],
      ['/users%2Fexport', { blockedMethods: ['users.export$'] }, false],
      ['/files/%2Fusers', { blockedMethods: ['files'] }, false],
      // Read as slashes, a method that is allowed too.
      ['/users/7%2Fcards', { blockedMethods: ['exportOne'] }, true],
      ['/users/7%2Fexport', {}, true],
      // As it stands it must match, and an encoded slash is never one between two segments.
      ['/users/7/cards%2F', { allowedMethods: ['.'] }, false],
      ['/users%2F7', { allowedMethods: ['.'] }, false],
      ['/users%2F7', {}, true],
    ])('judges %s under %j: %s', (path, permissions, mayRun) => {
      expect(createCallPolicy(table, permissions).mayRun('get', path)).toBe(mayRun);
    });
  });

  it('refuses another HTTP method of a known path once anything is restricted', () => {
    const policy = createCallPolicy([retrieve], { allowHttpGets: true });

    expect(policy.mayRun('GET', '/users/42')).toBe(true);
    expect(policy.mayRun('head', '/users/42')).toBe(false);
    expect(policy.mayRun('delete', '/users/42')).toBe(false);
  });
});

describe('mergePermissions', () => {
  it("lets the server's own settings override the configured ones", () => {
    expect(
      mergePermissions(
        { allowHttpGets: true, allowedMethods: ['a'] },
        { allowHttpGets: false, allowedMethods: ['b'] },
      ),
    ).toEqual({ allowHttpGets: false, allowedMethods: ['b'] });
    expect(mergePermissions({ allowHttpGets: true }, {})).toEqual({ allowHttpGets: true });
  });

  it('takes a key that holds undefined as not set', () => {
    const unset = {
      allowHttpGets: undefined,
      allowedMethods: undefined,
      blockedMethods: undefined,
    };

    expect(mergePermissions({ allowHttpGets: true, blockedMethods: ['a'] }, unset)).toEqual({
      allowHttpGets: true,
      blockedMethods: ['a'],
    });
    expect(allow(mergePermissions({ allowHttpGets: true }, unset))).toEqual(['users.list']);
  });

  it('blocks what either blocks', () => {
    expect(mergePermissions({ blockedMethods: ['a'] }, { blockedMethods: ['b'] })).toEqual({
      blockedMethods: ['a', 'b'],
    });
  });

  const configurations: MethodPermissions[] = [
    {},
    { allowHttpGets: true },
    { allowHttpGets: false },
    { allowedMethods: ['^users'] },
    { allowHttpGets: true, allowedMethods: ['create'], blockedMethods: ['Holders'] },
    { blockedMethods: ['list'] },
  ];
  const restrictions: MethodPermissions[] = [
    { allowHttpGets: false },
    { blockedMethods: ['users'] },
    { blockedMethods: ['matches-nothing'] },
    { allowHttpGets: false, blockedMethods: ['delete'] },
  ];

  it.each(
    configurations.flatMap((configured) =>
      restrictions.map((restriction) => [configured, restriction] as const),
    ),
  )('never widens %j by adding the restriction %j', (configured, restriction) => {
    const before = allow(configured);
    const after = allow(mergePermissions(configured, restriction));

    expect(after.filter((name) => !before.includes(name))).toEqual([]);
  });
});

describe('describeUnmatchedPatterns', () => {
  it('says nothing of patterns that match, those of a hidden method included', () => {
    expect(
      describeUnmatchedPatterns(methods, { allowedMethods: ['users'], blockedMethods: ['rotate'] }),
    ).toEqual([]);
    expect(describeUnmatchedPatterns(methods, {})).toEqual([]);
  });

  it.each([
    ['account_holders', 'accountHolders'],
    ['DELETE', 'delete'],
    ['acountHolders\\.', 'accountHolders'],
    ['^users\\.lists$', 'users.list'],
    ['accountHolders,users', 'accountHolders'],
  ])('says that the blocked pattern %s blocks nothing, and suggests %s', (pattern, nearest) => {
    const [notice, ...others] = describeUnmatchedPatterns(methods, { blockedMethods: [pattern] });

    expect(others).toEqual([]);
    expect(notice).toContain(`"${pattern}"`);
    expect(notice).toMatch(/blocks nothing/u);
    expect(notice).toContain(`nearest name is "${nearest}"`);
  });

  it('gives one notice for each pattern, saying which kind it is', () => {
    const notices = describeUnmatchedPatterns(methods, {
      allowedMethods: ['user_list', 'users', 'nope'],
      blockedMethods: ['Delete'],
    });

    expect(notices).toEqual([
      expect.stringMatching(/"user_list".*allows nothing/u),
      expect.stringMatching(/"nope".*allows nothing/u),
      expect.stringMatching(/"Delete".*blocks nothing/u),
    ]);
  });

  it('has no name to suggest for an SDK with no method', () => {
    expect(describeUnmatchedPatterns([], { blockedMethods: ['a'] })).toEqual([
      expect.not.stringContaining('nearest'),
    ]);
  });
});
