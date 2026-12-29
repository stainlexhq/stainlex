import { DiagnosticSeverity, DomainException, type IDiagnostic } from '@stainlex/diagnostics';
import {
  type IHttpRequester,
  type IMonitorHttpExchange,
  type IMonitorHttpRequest,
  MonitorFailureKind,
} from '@stainlex/monitor';
import { describe, expect, it } from 'vitest';

import type { IStatusInitAddresses } from '../interfaces/i-status-init-addresses.js';
import { createInitStoreCheckService } from '../status-init.wiring.js';
import {
  InMemoryPublishTarget,
  PublishTargetFault,
} from '../test-support/in-memory-publish-target.spec-support.js';

const random = { nextFloat: (): number => 0.5 };

const addresses: IStatusInitAddresses = {
  publicUrl: 'https://status.example.com',
  adminUrl: 'https://status-admin.example.net',
  publishTo: 's3://acme-status',
};

/** A store's own failure, as the S3 target raises it. */
class StoreRefusedException extends DomainException {
  readonly code = 'publishStoreFailed';

  readonly exitCode = 1;

  constructor() {
    super('Could not list the files in the store s3://acme-status: AccessDenied, HTTP 403.');
  }
}

/** The public address: it serves the store's front page as the store keeps it, with what a spec changes. */
class PublicAddress implements IHttpRequester {
  readonly requests: IMonitorHttpRequest[] = [];

  constructor(
    private readonly target: InMemoryPublishTarget,
    private readonly change: Partial<IMonitorHttpExchange> = {},
  ) {}

  send(request: IMonitorHttpRequest): Promise<IMonitorHttpExchange> {
    this.requests.push(request);
    const page = this.target.files.get('index.html');
    return Promise.resolve({
      status: page === undefined ? 404 : 200,
      headers: {
        'content-type': page?.contentType ?? '',
        'cache-control': page?.cacheControl ?? '',
        'access-control-allow-origin': '*',
      },
      body: page?.bytes ?? new Uint8Array(),
      timeMs: 1,
      failure: null,
      ...this.change,
    });
  }
}

/** Runs the check on a store whose address answers with a change. */
function check(
  target: InMemoryPublishTarget,
  change: Partial<IMonitorHttpExchange> = {},
): Promise<IDiagnostic[]> {
  return createInitStoreCheckService(new PublicAddress(target, change), random).check(
    target,
    addresses,
  );
}

describe('InitStoreCheckService (F50, task 1771)', () => {
  it('finds nothing wrong, and leaves nothing behind', async () => {
    const target = new InMemoryPublishTarget();

    await expect(check(target)).resolves.toEqual([]);
    expect([...target.files.keys()]).toEqual([]);
  });

  it('says what is wrong with the store and its address', async () => {
    const careless = new InMemoryPublishTarget();
    careless.fault = PublishTargetFault.ignoreIfMatch;
    expect(await check(careless)).toMatchObject([{ code: 'Status/StoreWithoutConditions' }]);

    const refusing = new InMemoryPublishTarget();
    refusing.beforeCall = ({ operation }): Promise<void> =>
      operation === 'list' ? Promise.reject(new StoreRefusedException()) : Promise.resolve();
    const [refused] = await check(refusing);
    expect(refused).toMatchObject({
      code: 'Status/PublishFailed',
      severity: DiagnosticSeverity.error,
    });
    expect(refused?.message).toContain('AccessDenied, HTTP 403. Check the name of the bucket');

    const target = new InMemoryPublishTarget();
    const [wrong, ...others] = await check(target, { headers: {} });
    expect(others).toEqual([]);
    expect(wrong).toMatchObject({
      code: 'Status/PublicAddressWrong',
      severity: DiagnosticSeverity.warning,
    });
    expect(wrong?.message).toContain('text/html');
    expect(wrong?.message).toContain('max-age=30');
    expect(wrong?.message).toContain('Access-Control-Allow-Origin');
    expect([...target.files.keys()]).toEqual([]);
  });

  it.each([
    [{ status: 403 }, 'HTTP 403, so make the files public and index.html the index page'],
    [{ body: new TextEncoder().encode('Welcome to nginx') }, 'another page than index.html'],
    [
      { failure: { kind: MonitorFailureKind.network, reason: 'fetch failed: ENOTFOUND' } },
      'it does not answer (fetch failed: ENOTFOUND)',
    ],
  ])('names the one thing to correct when the address answers %j', async (change, problem) => {
    const [wrong, ...others] = await check(new InMemoryPublishTarget(), change);

    expect(others).toEqual([]);
    expect(wrong?.message).toContain(problem);
    expect(wrong?.message).not.toContain('Cache-Control');
  });

  it('compares with a page that is there already, and does not touch it', async () => {
    const target = new InMemoryPublishTarget();
    await target.write('index.html', new TextEncoder().encode('<h1>Acme</h1>'), {
      contentType: 'text/html; charset=utf-8',
      cacheControl: 'public, max-age=30',
    });
    const before = target.files.get('index.html');

    await expect(check(target)).resolves.toEqual([]);
    expect(target.files.get('index.html')).toBe(before);
  });

  it('does not open the address of a folder, which nothing serves yet', async () => {
    const target = new InMemoryPublishTarget();
    const address = new PublicAddress(target);
    const service = createInitStoreCheckService(address, random);

    await expect(service.check(target, { ...addresses, publishTo: './page' })).resolves.toEqual([]);
    expect(address.requests).toEqual([]);
  });
});
