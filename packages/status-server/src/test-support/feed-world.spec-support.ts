import { type IStatusFeed, toStatusFeedKey, toStatusFeedText } from '@stainlex/monitor';
import {
  ComponentSignalService,
  createStatusModule,
  type IStatusTeamAlertsConfig,
  type IWatchingCheck,
  type SignalState,
} from '@stainlex/status';
import { InMemoryPublishTarget } from '@stainlex/status/test-support/in-memory-publish-target';
import { type IRecordedFeed, recordingStartMs } from '@stainlex/status/test-support/recorded-feeds';
import { SettableGate } from '@stainlex/status/test-support/status-clock-fixture';

import { DraftAlertService } from '../services/draft-alert.service.js';
import { FeedPartService } from '../services/feed-part.service.js';
import { FeedReaderService } from '../services/feed-reader.service.js';
import { FeedSourceService } from '../services/feed-source.service.js';
import { FeedTroubleService } from '../services/feed-trouble.service.js';
import { TickService } from '../services/tick.service.js';
import { TimePartService } from '../services/time-part.service.js';
import { AdminHealthService } from '../services/admin-health.service.js';
import { HeartbeatService } from '../services/heartbeat.service.js';
import { ComponentScreens } from './component-screens.spec-support.js';
import { FakeHttpRequester } from './tick-world.spec-support.js';

const minuteMs = 60_000;
const teamAlerts: IStatusTeamAlertsConfig = { slackWebhook: 'https://slack.example.com/hook' };

/** Where {@link FeedWorld} pings after a good tick. */
export const feedHeartbeatUrl = 'https://heartbeat.example.com/ping';

/** Where the messages to the team lead. */
export const feedAdminUrl = 'https://admin.example.com';

/** What the database says about a component's checks. */
interface IStoredSignal {
  state: SignalState;
  failingSince: number | null;
}

/** The admin with the mockups' components, a store with the monitor's feeds, and a tick that reads it. */
export class FeedWorld {
  /** Takes the messages to the team, and the heartbeat. */
  readonly httpRequester = new FakeHttpRequester();

  /** What the server logged. */
  readonly logLines: string[] = [];

  /** Says whether what was written without the admin is taken in. */
  readonly gate = new SettableGate();

  /** The stores of the monitor's history, by address. */
  readonly stores = new Map([['s3://acme-monitor/history', new InMemoryPublishTarget()]]);

  private constructor(readonly screens: ComponentScreens) {}

  /** Opens a page whose `Payments API` is watched by some checks; close it after the test. */
  static async open(checks: readonly string[] = ['payments']): Promise<FeedWorld> {
    const world = new FeedWorld(await ComponentScreens.open({}, recordingStartMs));
    await world.watch(checks.map((checkName) => ({ checkName, fixedStatus: null })));
    return world;
  }

  /** The store that is there from the start. */
  get store(): InMemoryPublishTarget {
    const [first] = this.stores.values();
    if (first === undefined) throw new Error('there is no store');
    return first;
  }

  /** Closes the database and deletes it. */
  close(): Promise<void> {
    return this.screens.close();
  }

  /** Makes some checks those that watch `Payments API`. */
  async watch(checks: readonly IWatchingCheck[]): Promise<void> {
    const { id } = await this.screens.find('Payments API');
    const request = this.screens.asMember('owner');
    await this.screens.content.componentChecks.setChecks(request, id, checks);
  }

  /** Puts a feed into a store, as the monitor does. */
  async put(feed: IStatusFeed, store: InMemoryPublishTarget = this.store): Promise<void> {
    const body = new TextEncoder().encode(toStatusFeedText(feed));
    const options = { contentType: 'application/json', cacheControl: 'no-store' };
    await store.openWriter().write(toStatusFeedKey(feed.location), body, options);
  }

  /** Moves the clock to a minute of the recordings, and ticks 20 seconds later, on a server that has just started. */
  async tickAt(minute: number): Promise<void> {
    const { clock } = this.screens.access;
    const { store } = this.screens.access.server;
    clock.advance(recordingStartMs + minute * minuteMs + 20_000 - clock.now().getTime());
    const { httpRequester } = this;
    const reportFailure = (line: string): void => void this.logLines.push(line);
    const alerts = this.screens.access.buildServerModule().createTeamAlertService({
      ...{ store, config: { teamAlerts }, httpRequester, mailer: null, reportFailure },
    });
    const statusModule = createStatusModule(this.screens.access.parts);
    const clockServices = statusModule.createClockServices(store, this.gate);
    const part = new FeedPartService({
      drafts: clockServices.drafts,
      draftAlerts: new DraftAlertService({ alerts, adminUrl: feedAdminUrl, clockServices }),
      reader: store.reader,
      feeds: new FeedReaderService(
        [...this.stores].map(([address, files]) => ({ address, files })),
      ),
      sources: new FeedSourceService(store, clock),
      signals: new ComponentSignalService(store, clock),
      troubles: new FeedTroubleService(clock),
      alerts,
    });
    const clockPart = new TimePartService({
      ...{ reader: store.reader, alerts, adminUrl: null, reportFailure },
      clockServices,
    });
    await new TickService([clockPart, part], {
      ...{ leases: store.leases, alerts, reportFailure },
      health: new AdminHealthService(clock),
      heartbeat: new HeartbeatService(feedHeartbeatUrl, httpRequester, alerts, reportFailure),
    }).runTick(new AbortController().signal);
  }

  /** Plays a recording: at each minute the monitor writes, if it does, and the server ticks. */
  async play(recording: readonly IRecordedFeed[], from: number, to: number): Promise<void> {
    for (let minute = from; minute <= to; minute += 1) {
      const recorded = recording.find((one) => one.minute === minute);
      if (recorded !== undefined) await this.put(recorded.feed);
      await this.tickAt(minute);
    }
  }

  /** @returns what is kept of `Payments API`. */
  async readSignal(): Promise<IStoredSignal | undefined> {
    const { id } = await this.screens.find('Payments API');
    const [row] = await this.screens.access.server.store.reader.readAll<IStoredSignal>({
      sql: 'SELECT state, failingSince FROM signal WHERE componentId = ?1',
      values: [id],
    });
    return row;
  }

  /** @returns the messages the team got since the last call. */
  takeMessages(): string[] {
    const { requests } = this.httpRequester;
    const messages = requests.filter(({ url }) => url === teamAlerts.slackWebhook);
    requests.splice(0);
    return messages.map(({ body }) => {
      const text = typeof body === 'string' ? body : new TextDecoder().decode(body ?? undefined);
      return (JSON.parse(text) as { text: string }).text;
    });
  }
}
