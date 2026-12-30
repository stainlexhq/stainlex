import { describe, expect, it } from 'vitest';

import { buildApiDocument } from './api-document.function.js';
import { buildApiCommandLines, listReferenceCalls } from './api-reference.function.js';

describe('buildApiCommandLines (F50, task 1743)', () => {
  it('writes a call on one line for a Unix shell and for PowerShell, each with its own quotes', () => {
    const call = listReferenceCalls(buildApiDocument()).find(
      ({ operation }) => operation.operationId === 'createComponent',
    );
    if (call === undefined) throw new Error('There is no such call.');

    const body = { component: { name: "Payments' API" } };
    expect(buildApiCommandLines(call, 'https://admin.example.com', 'acme', body)).toEqual({
      unix: String.raw`curl -X POST 'https://admin.example.com/v1/pages/acme/components' -H 'Authorization: Bearer YOUR_KEY' -H 'Content-Type: application/json' -d '{"component":{"name":"Payments'\'' API"}}'`,
      powerShell: `Invoke-RestMethod 'https://admin.example.com/v1/pages/acme/components' -Method POST -Headers @{ Authorization = 'Bearer YOUR_KEY' } -ContentType 'application/json' -Body '{"component":{"name":"Payments'' API"}}'`,
    });
  });
});
