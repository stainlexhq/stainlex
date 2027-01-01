import {
  type ILinkedPage,
  type ILinkedPageRead,
  type ILinkedPageShown,
  LinkedPageStateService,
} from '@stainlex/status';
import { vi } from 'vitest';

import { letWorkGoOn } from '../../../monitor/src/test-support/crypto-work.spec-support.js';
import type { IAdminHandlerOptions } from '../interfaces/i-admin-handler-options.js';
import type { ITickPart } from '../interfaces/i-tick-part.js';
import { AdminHealthService } from '../services/admin-health.service.js';
import { LinkedPagePartService } from '../services/linked-page-part.service.js';
import { LinkedPageReaderService } from '../services/linked-page-reader.service.js';
import { LinkedPageTroubleService } from '../services/linked-page-trouble.service.js';
import { TickService } from '../services/tick.service.js';
import { ComponentScreens } from './component-screens.spec-support.js';
import { FakeGuardedFetch } from './fake-guarded-fetch.spec-support.js';
import { FakeHttpRequester } from './tick-world.spec-support.js';

/** One step of the timers while something is under way. */
const stepMs = 250;

/** The database is asked between two steps; it gets this many turns of the loop to answer, once every hash is made. */
const turnsPerStep = 5;

const slackWebhook = 'https://slack.example.com/hook';

/**
 * A page with a list of other status pages, the hosts of those, and a tick that reads them. The timers must be fake: the
 * clock and the timers move together, a step at a time, while something is under way.
 */
export class LinkedPageWorld {
  /** Takes the messages to the team. */
  readonly httpRequester = new FakeHttpRequester();

  /** What the server logged. */
  readonly logLines: string[] = [];

  /** The part that tells the team, which lives as long as the server. */
  private troubles: LinkedPageTroubleService | null = null;

  private constructor(
    readonly screens: ComponentScreens,
    /** The hosts of the other pages. */
    readonly guardedFetch: FakeGuardedFetch,
  ) {}

  /**
   * Opens a page with an empty list; close it after the test.
   *
   * @param options - what the host sets otherwise.
   */
  static async open(options: Partial<IAdminHandlerOptions> = {}): Promise<LinkedPageWorld> {
    const guardedFetch = new FakeGuardedFetch();
    const screens = await ComponentScreens.open({ guardedFetch, ...options });
    return new LinkedPageWorld(screens, guardedFetch);
  }

  /** Puts pages on the list: `Vendor 0` at `vendor0.example.com`, and so on. */
  async addPages(count: number): Promise<void> {
    await this.screens.content.linkedPages.add(
      this.screens.asMember('owner'),
      Array.from({ length: count }, (_value, place) => ({
        name: `Vendor ${String(place)}`,
        url: `vendor${String(place)}.example.com`,
      })),
    );
  }

  /** The part that reads, on a server that has just started. */
  createPart(): LinkedPagePartService {
    const { access, content } = this.screens;
    const reader = new LinkedPageReaderService(this.guardedFetch, access.clock);
    return new LinkedPagePartService(
      access.server.store,
      content.linkedPages,
      reader,
      access.clock,
    );
  }

  /** Ticks once, with a team on Slack unless said otherwise, and with other parts beside the two of the list. */
  async tick(otherParts: readonly ITickPart[] = [], hasTeam = true): Promise<void> {
    const { access, content } = this.screens;
    const { store } = access.server;
    const reportFailure = (line: string): void => void this.logLines.push(line);
    const config = hasTeam ? { teamAlerts: { slackWebhook } } : {};
    const alerts = access.buildServerModule().createTeamAlertService({
      ...{ store, config, httpRequester: this.httpRequester, mailer: null, reportFailure },
    });
    this.troubles ??= new LinkedPageTroubleService({
      ...{ store, linkedPages: content.linkedPages, clock: access.clock },
      ...{ alerts, adminUrl: null, reportFailure },
    });
    const ticks = new TickService([this.createPart(), ...otherParts], {
      ...{ leases: store.leases, alerts, reportFailure, heartbeat: null },
      health: new AdminHealthService(access.clock),
    });
    await this.finish(ticks.runTick(new AbortController().signal));
    // On a server it has a loop of its own.
    await this.finish(ticks.runPart(this.troubles));
  }

  /** Ticks once a minute, `count` times. */
  async tickMinutes(count: number): Promise<void> {
    for (let minute = 0; minute < count; minute += 1) {
      const startMs = this.nowMs;
      await this.tick();
      this.wait(Math.max(0, 60_000 - (this.nowMs - startMs)));
    }
  }

  /** The time of the clock. */
  get nowMs(): number {
    return this.screens.access.clock.now().getTime();
  }

  /** Moves the clock alone. */
  wait(durationMs: number): void {
    this.screens.access.clock.advance(durationMs);
  }

  /** Lets time pass until some work is over. It stands still while the work hashes, which takes as long as the machine needs. */
  async finish(work: Promise<unknown>): Promise<void> {
    const progress = { isOver: false };
    const watched = work.finally(() => (progress.isOver = true));
    watched.catch(() => undefined);
    await letWorkGoOn(turnsPerStep);
    while (!progress.isOver) {
      this.wait(stepMs);
      await vi.advanceTimersByTimeAsync(stepMs);
      await letWorkGoOn(turnsPerStep);
    }
    await watched;
  }

  /** @returns the lines of the list. */
  listPages(): Promise<ILinkedPage[]> {
    return this.screens.content.linkedPages.list('page');
  }

  /** @returns what is kept of a page's reads. */
  async findRead(name: string): Promise<ILinkedPageRead | undefined> {
    const line = (await this.listPages()).find((page) => page.name === name);
    const reads = await this.screens.content.linkedPages.listReads('page');
    return reads.find(({ linkedPageId }) => linkedPageId === line?.id);
  }

  /** @returns what the page shows of a line now. */
  async show(name: string): Promise<ILinkedPageShown> {
    const states = new LinkedPageStateService(this.screens.access.clock);
    return states.resolve(true, await this.findRead(name));
  }

  /** @returns the messages the team got since the last call. */
  takeMessages(): string[] {
    return this.httpRequester.requests.splice(0).map(({ body }) => {
      const text = typeof body === 'string' ? body : new TextDecoder().decode(body ?? undefined);
      return (JSON.parse(text) as { text: string }).text;
    });
  }
}
