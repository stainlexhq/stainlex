import { describe, expect, it } from 'vitest';

import type { IVariableScope } from '../interfaces/i-variable-scope.js';
import { TemplateResolverService } from './template-resolver.service.js';

const resolver = new TemplateResolverService();
const emptyScope: IVariableScope = {
  builtIns: {},
  environmentVariables: {},
  checkVariables: {},
  extracted: {},
  environment: {},
};

describe('TemplateResolverService', () => {
  it('resolves {{env.NAME}} inside an environment variable one level only', () => {
    const scope: IVariableScope = {
      ...emptyScope,
      environmentVariables: { token: 'Bearer {{env.API_TOKEN}} {{other}}' },
      environment: { API_TOKEN: '{{env.NESTED}}' },
    };
    expect(resolver.resolve('{{token}}', scope)).toEqual({
      text: 'Bearer {{env.NESTED}} {{other}}',
      unresolvedNames: [],
    });
    expect(resolver.resolve('{{token}}', { ...scope, environment: {} }).unresolvedNames).toEqual([
      'env.API_TOKEN',
    ]);
  });

  it("resolves {{env.NAME}} inside a check's variable one level only, never inside an extracted value", () => {
    const scope: IVariableScope = {
      ...emptyScope,
      checkVariables: { token: 'Bearer {{env.API_TOKEN}} {{other}}' },
      environment: { API_TOKEN: '{{env.NESTED}}' },
    };
    expect(resolver.resolve('{{token}}', scope)).toEqual({
      text: 'Bearer {{env.NESTED}} {{other}}',
      unresolvedNames: [],
    });
    expect(resolver.resolve('{{token}}', { ...scope, environment: {} }).unresolvedNames).toEqual([
      'env.API_TOKEN',
    ]);
    const extracted = { token: '{{env.API_TOKEN}}' };
    expect(resolver.resolve('{{token}}', { ...scope, extracted }).text).toBe('{{env.API_TOKEN}}');
  });

  it('prefers an extracted value over a check variable', () => {
    const scope: IVariableScope = {
      ...emptyScope,
      builtIns: { id: 'built-in' },
      environmentVariables: { id: 'environment' },
      checkVariables: { id: 'check' },
      extracted: { id: 'extracted' },
    };
    expect(resolver.resolve('{{id}}', scope)).toEqual({ text: 'extracted', unresolvedNames: [] });
    expect(resolver.resolve('{{id}}', { ...scope, extracted: {} }).text).toBe('check');
    expect(resolver.resolve('{{id}}', { ...scope, extracted: {}, checkVariables: {} }).text).toBe(
      'environment',
    );
  });

  it('reports {{ownerId}} as unresolved', () => {
    const result = resolver.resolve('/o/{{ownerId}}/{{env.TOKEN}}', emptyScope);
    expect(result).toEqual({
      text: '/o/{{ownerId}}/{{env.TOKEN}}',
      unresolvedNames: ['ownerId', 'env.TOKEN'],
    });
    expect(resolver.resolve('{{constructor}}', emptyScope).unresolvedNames).toEqual([
      'constructor',
    ]);
  });

  it('reports an environment variable that is set to an empty text as unresolved', () => {
    const resolved = new TemplateResolverService().resolve('Bearer {{env.TOKEN}}', {
      builtIns: {},
      environmentVariables: {},
      checkVariables: {},
      extracted: {},
      environment: { TOKEN: '' },
    });
    expect(resolved).toEqual({ text: 'Bearer {{env.TOKEN}}', unresolvedNames: ['env.TOKEN'] });
  });

  it('writes a literal {{ for \\{{', () => {
    const scope: IVariableScope = {
      ...emptyScope,
      builtIns: { baseUrl: 'http://x' },
      environment: { K: 'v' },
    };
    expect(resolver.resolve('\\{{baseUrl}} {{baseUrl}} {{env.K}}', scope)).toEqual({
      text: '{{baseUrl}} http://x v',
      unresolvedNames: [],
    });
  });

  it('resolves strings inside a JSON value and leaves keys and other values alone', () => {
    const scope: IVariableScope = { ...emptyScope, checkVariables: { a: '1' } };
    const result = resolver.resolveJson({ '{{a}}': ['{{a}}', 2, null, { n: '{{b}}' }] }, scope);
    expect(result).toEqual({
      value: { '{{a}}': ['1', 2, null, { n: '{{b}}' }] },
      unresolvedNames: ['b'],
    });
  });
});
