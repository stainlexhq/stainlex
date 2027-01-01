import type { IClock } from '@stainlex/writer-kit';

import { forwardedCountHeader } from '../constants/forwarded-count-header.constant.js';
import { tickTimes } from '../constants/tick-times.constant.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IOpenRoute } from '../interfaces/i-route.js';
import { countForwardedAddresses } from './client-address.function.js';

/**
 * Knows whether this server still does its work (F50, design part 3 §16.1): whether a tick finished lately. It is kept in
 * memory, so that another server on the same database cannot make a dead one look alive.
 */
export class AdminHealthService {
  private lastTickAtMs: number | null = null;

  /** @param clock - the only source of now. */
  constructor(private readonly clock: IClock) {}

  /** Notes that a tick came to its end, whether its parts failed or not. */
  noteTickFinished(): void {
    this.lastTickAtMs = this.clock.now().getTime();
  }

  /** @returns `GET /healthz`, which says yes or no with its status, and how many addresses came with the request. */
  buildRoutes(): readonly IOpenRoute[] {
    return [
      {
        method: 'GET',
        path: '/healthz',
        role: 'none',
        limit: RouteLimit.open,
        scope: RouteScope.none,
        handle: ({ headers }) => this.answer(headers.get('X-Forwarded-For')),
      },
    ];
  }

  private answer(forwardedFor: string | null): Response {
    const headers = { [forwardedCountHeader]: String(countForwardedAddresses(forwardedFor)) };
    return this.isHealthy()
      ? new Response('healthy\n', { headers })
      : new Response('unhealthy\n', { status: 503, headers });
  }

  private isHealthy(): boolean {
    return (
      this.lastTickAtMs !== null &&
      this.clock.now().getTime() - this.lastTickAtMs < tickTimes.healthyForMs
    );
  }
}
