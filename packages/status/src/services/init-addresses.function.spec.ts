import { describe, expect, it } from 'vitest';

import { InitOptionInvalidException } from '../exceptions/init-option-invalid.exception.js';
import { resolveInitAddresses } from './init-addresses.function.js';

const names = { page: 'status.example.com', admin: 'status-admin.example.net' };

describe('resolveInitAddresses (F50, task 1771)', () => {
  it('takes a name as people copy it', () => {
    expect(
      resolveInitAddresses({ ...names, page: ' https://Status.example.com/ ', store: 's3://acme' }),
    ).toEqual({
      publicUrl: 'https://status.example.com',
      adminUrl: 'https://status-admin.example.net',
      publishTo: 's3://acme',
    });
  });

  it('needs no name for a try with a folder', () => {
    expect(resolveInitAddresses({ page: null, admin: null, store: './page' })).toEqual({
      publicUrl: 'http://localhost:8490',
      adminUrl: 'http://localhost:8480',
      publishTo: './page',
    });
  });

  it.each(['acme-status', '.', './', './.', './..', '../page', '/page', 's3://', 's3://k:s@acme'])(
    'refuses the store %s, and does not repeat it',
    (store) => {
      expect(() => resolveInitAddresses({ ...names, store })).toThrow(InitOptionInvalidException);
      expect(() => resolveInitAddresses({ ...names, store })).not.toThrow('k:s');
    },
  );

  it.each([null, '', 'localhost', '10.0.0.1', 'http://status.example.com', 'example.com/status'])(
    'refuses %s as the name of the page',
    (page) => {
      expect(() => resolveInitAddresses({ ...names, page, store: 's3://acme' })).toThrow('--page');
    },
  );

  it('refuses one name for both, and one name alone with a folder', () => {
    const page = 'status.example.com';
    expect(() => resolveInitAddresses({ page, admin: page, store: 's3://acme' })).toThrow(
      '--admin',
    );
    expect(() => resolveInitAddresses({ page, admin: null, store: './page' })).toThrow('--admin');
  });
});
