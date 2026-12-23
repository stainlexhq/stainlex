import { describe, expect, it } from 'vitest';

import { aMethod, aModel, aResource, aWebSocketMethod } from './postman-method.spec-support.js';
import { PostmanMethodIndexService } from './postman-method-index.service.js';
import { PostmanRequestMatchService } from './postman-request-match.service.js';

const service = new PostmanMethodIndexService(new PostmanRequestMatchService());
const enabledTargets = ['typescript', 'python'];

describe('PostmanMethodIndexService', () => {
  it('drops a method with document: false', () => {
    const model = aModel([
      aResource('pets', { methods: [aMethod('get', { isDocumented: false }), aMethod('list')] }),
    ]);

    expect(
      service.listKeptMethods(model, enabledTargets).map(({ methodPath }) => methodPath),
    ).toStrictEqual(['pets.list']);
  });

  it('drops a method under a resource with document: false', () => {
    const model = aModel([
      aResource('pets', {
        isDocumented: false,
        methods: [aMethod('list')],
        subresources: [aResource('toys', { methods: [aMethod('list')] })],
      }),
    ]);

    expect(service.listKeptMethods(model, enabledTargets)).toStrictEqual([]);
  });

  it('drops a method skipped for every enabled target', () => {
    const model = aModel([
      aResource('pets', {
        methods: [aMethod('list', { excludedTargets: ['typescript', 'python'] })],
      }),
    ]);

    expect(service.listKeptMethods(model, enabledTargets)).toStrictEqual([]);
  });

  it('keeps a method skipped for one target', () => {
    const model = aModel([
      aResource('pets', { methods: [aMethod('list', { excludedTargets: ['python'] })] }),
    ]);

    expect(service.listKeptMethods(model, enabledTargets)).toHaveLength(1);
  });

  it('keeps a method of a custom resource', () => {
    const model = aModel([aResource('pets', { isCustom: true, methods: [aMethod('list')] })]);

    expect(service.listKeptMethods(model, enabledTargets)).toHaveLength(1);
  });

  it('lists a client method at the root', () => {
    const model = aModel(
      [
        aResource('pets', {
          methods: [aMethod('list')],
          subresources: [aResource('toys', { methods: [aMethod('get')] })],
        }),
      ],
      [aMethod('health')],
    );

    const entries = service.listKeptMethods(model, enabledTargets);

    expect(entries.map(({ methodPath }) => methodPath)).toStrictEqual([
      'pets.list',
      'pets.toys.get',
      'health',
    ]);
    expect(entries.map(({ folderPath }) => folderPath)).toStrictEqual([
      ['pets'],
      ['pets', 'toys'],
      [],
    ]);
    expect(entries[2]?.key).toBe('GET /health');
  });

  it('lists the key of a method the drop rules remove', () => {
    const model = aModel([
      aResource('pets', { methods: [aMethod('get', { isDocumented: false })] }),
    ]);

    expect([...service.listBoundKeys(model)]).toStrictEqual(['GET /get']);
  });

  it('raises a Note for a WebSocket method', () => {
    const model = aModel([aResource('pets', { webSocketMethod: aWebSocketMethod('listen') })]);

    const [note] = service.listWebSocketDiagnostics(model);

    expect(note).toMatchObject({ code: 'Postman/MethodNotConverted', severity: 'note' });
    expect(note?.message).toContain('pets.listen');
  });

  it('raises no Note for a WebSocket method under a hidden resource', () => {
    const hidden = aResource('pets', {
      isDocumented: false,
      subresources: [aResource('toys', { webSocketMethod: aWebSocketMethod('listen') })],
    });

    expect(service.listWebSocketDiagnostics(aModel([hidden]))).toStrictEqual([]);
  });
});
