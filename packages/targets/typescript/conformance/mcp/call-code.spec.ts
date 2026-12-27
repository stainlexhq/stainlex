import { describe, expect, it } from 'vitest';

import { ConformanceCallShape } from '../src/conformance-call-shape';
import type { IConformanceMethodName } from '../src/interfaces/i-conformance-method-name';
import { writeCallCode } from './call-code';

const method: IConformanceMethodName = {
  neutral: 'accounts.notes.create',
  memberPath: ['accounts', 'notes', 'create'],
  positionalArguments: ['account_id'],
  hasParamsArgument: true,
  callShape: ConformanceCallShape.request,
  hasRequestOptionsArgument: true,
  webSocketEntry: null,
  browserWebSocketEntry: null,
};

describe('writeCallCode', () => {
  it('passes the positional arguments, then the others in one object', () => {
    expect(writeCallCode(method, { text: 'Say "hi"', account_id: 'a1' })).toBe(
      'async function run(client) {\n  return await client.accounts.notes.create("a1", {"text":"Say \\"hi\\""});\n}',
    );
  });

  it('passes no object when there is nothing to put in it', () => {
    expect(writeCallCode(method, { account_id: 'a1' })).toContain('create("a1");');
  });
});
