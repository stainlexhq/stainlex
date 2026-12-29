import {
  logLine,
  type StatusConfigPart,
  statusConfigPartRules,
  toSafeText,
} from '@stainlex/status';

import { teamAlertWords } from '../constants/team-alert-words.constant.js';
import type { IPartTrouble } from '../interfaces/i-part-trouble.js';
import type { IStoppedPartClaim } from '../interfaces/i-stopped-part-claim.js';
import type { ITeamAlert } from '../interfaces/i-team-alert.js';
import type { ITeamAlertDelivery } from '../interfaces/i-team-alert-delivery.js';
import type { ITeamAlertOptions } from '../interfaces/i-team-alert-options.js';
import type { ITeamAlerter } from '../ports/team-alerter.port.js';
import type { StoppedPartService } from './stopped-part.service.js';

/** The most lines of one message, so that it stays one that is read. */
const mostLines = 10;

/** @returns the name under which one thing about a part is remembered. */
function toTroubleName(part: StatusConfigPart, subject: string): string {
  return `${part}: ${subject}`;
}

/**
 * Tells the team what it should know, on every channel it has (F50, design part 1 §2 and part 3 §16.1).
 *
 * @remarks
 * - **Nothing here rejects.** Whoever has something to tell is busy with something else that must go on. What goes wrong
 *   is one line in the log.
 * - **Each channel is tried alone.** One that fails is itself a part that stopped, so the others say so, once.
 */
export class TeamAlertService {
  /**
   * @param alerters - the channels of `teamAlerts` in `status.yml`; none is allowed.
   * @param stoppedParts - remembers which parts the team was told of.
   * @param adminUrl - where the messages about a part lead; `null` when it is not known.
   * @param reportFailure - writes a line to the log.
   */
  constructor(
    private readonly alerters: readonly ITeamAlerter[],
    private readonly stoppedParts: StoppedPartService,
    private readonly adminUrl: string | null,
    private readonly reportFailure: ITeamAlertOptions['reportFailure'],
  ) {}

  /** Whether there is any channel at all to tell the team on. */
  get hasChannels(): boolean {
    return this.alerters.length > 0;
  }

  /**
   * Sends one message on every channel, one attempt each.
   *
   * @param alert - what to say.
   * @returns whether at least one channel took it, for a caller that must repeat what nobody heard.
   */
  async tell(alert: ITeamAlert): Promise<boolean> {
    const deliveries = await this.deliver(alert, this.alerters);
    await this.noteChannels(deliveries);
    return this.isHeard(deliveries);
  }

  /**
   * Tells the team that a part does not work: once, however often and by however many servers this is called.
   *
   * @param part - the part.
   * @param reason - why, in a few words; addresses are taken out of it.
   * @remarks
   * Call it each time the part is found not working. That repeats a message that no channel took.
   */
  async tellStopped(part: StatusConfigPart, reason: string): Promise<void> {
    await this.noteChannels(await this.announceStop(part, reason, this.alerters));
  }

  /**
   * Tells the team that a part works again, once, and only if it was told of the stop.
   *
   * @param part - the part.
   * @remarks
   * Call it each time the part is found working; without a stop it costs one read.
   */
  async tellBack(part: StatusConfigPart): Promise<void> {
    await this.noteChannels(await this.announceBack(part));
  }

  /**
   * Tells the team what is wrong with a part that works on the whole, such as a monitor that is silent at one location:
   * once of each thing, and once when it is over.
   *
   * @param part - the part.
   * @param troubles - everything that is wrong now.
   * @param undecided - what may still be wrong although nobody can say so now: the team is not told that it is over.
   * @remarks
   * Call it each time the part was looked at. What is new since the last time goes out in one message, so that a hundred
   * checks that lack the same variable are not a hundred messages.
   */
  async tellTroubles(
    part: StatusConfigPart,
    troubles: readonly IPartTrouble[],
    undecided: ReadonlyArray<Pick<IPartTrouble, 'subject'>>,
  ): Promise<void> {
    await this.noteChannels(await this.guard(part, () => this.announceTroubles(part, troubles)));
    const open = new Set([...troubles, ...undecided].map(({ subject }) => subject));
    await this.noteChannels(await this.guard(part, () => this.announceEnds(part, open)));
  }

  /** Tells every channel of the troubles the team does not know, in one message. */
  private async announceTroubles(
    part: StatusConfigPart,
    troubles: readonly IPartTrouble[],
  ): Promise<ITeamAlertDelivery[]> {
    const news: IPartTrouble[] = [];
    for (const trouble of troubles) {
      const claim = await this.stoppedParts.claimStop(toTroubleName(part, trouble.subject));
      if (claim === null) continue;
      news.push(trouble);
      if (claim.stoppedAtMs === claim.claimedAtMs) {
        this.reportFailure(logLine`${trouble.code}: ${trouble.subject}. ${trouble.reason}`);
      }
    }
    const lines = news.map(
      ({ subject, reason }) => `${toSafeText(subject)}: ${toSafeText(reason)}`,
    );
    return this.announceLines(teamAlertWords.troubled, part, lines, () =>
      Promise.all(
        news.map(({ subject }) => this.stoppedParts.confirmStopTold(toTroubleName(part, subject))),
      ),
    );
  }

  /** Tells every channel which troubles are over, in one message. */
  private async announceEnds(
    part: StatusConfigPart,
    open: ReadonlySet<string>,
  ): Promise<ITeamAlertDelivery[]> {
    const start = toTroubleName(part, '');
    const names = await this.stoppedParts.listStopped(start);
    const overNames: string[] = [];
    const lines: string[] = [];
    for (const name of names.filter((one) => !open.has(one.slice(start.length)))) {
      const claim = await this.stoppedParts.claimBack(name);
      if (claim === null) continue;
      overNames.push(name);
      lines.push(`${toSafeText(name.slice(start.length))}: ${this.describeOutage(claim)}`);
    }
    return this.announceLines(teamAlertWords.untroubled, part, lines, () =>
      Promise.all(overNames.map((name) => this.stoppedParts.confirmBackTold(name))),
    );
  }

  /** Sends some lines as one message, and notes that the team was told once somebody took it. */
  private async announceLines(
    state: string,
    part: StatusConfigPart,
    lines: readonly string[],
    confirm: () => Promise<unknown>,
  ): Promise<ITeamAlertDelivery[]> {
    if (lines.length === 0) return [];
    const shown = lines.slice(0, mostLines);
    const rest = lines.length > mostLines ? [teamAlertWords.andMore(lines.length - mostLines)] : [];
    const alert = this.buildPartAlert(state, part, [...shown, ...rest].join('\n'));
    const deliveries = await this.deliver(alert, this.alerters);
    if (this.isHeard(deliveries)) await confirm();
    return deliveries;
  }

  /** Tells some channels of a stop, and gives their answers; none when there was nothing to tell. */
  private announceStop(
    part: StatusConfigPart,
    reason: string,
    alerters: readonly ITeamAlerter[],
  ): Promise<ITeamAlertDelivery[]> {
    return this.guard(part, async () => {
      const claim = await this.stoppedParts.claimStop(part);
      if (claim === null) {
        return [];
      }
      const text = `Since ${this.formatTime(claim.stoppedAtMs)}.\n${toSafeText(reason)}`;
      const alert = this.buildPartAlert(teamAlertWords.stopped, part, text);
      const deliveries = await this.deliver(alert, alerters);
      if (this.isHeard(deliveries)) {
        await this.stoppedParts.confirmStopTold(part);
      }
      return deliveries;
    });
  }

  /** Tells every channel that a part is back, and gives their answers; none when there was nothing to tell. */
  private announceBack(part: StatusConfigPart): Promise<ITeamAlertDelivery[]> {
    return this.guard(part, async () => {
      const claim = await this.stoppedParts.claimBack(part);
      if (claim === null) {
        return [];
      }
      const alert = this.buildPartAlert(teamAlertWords.back, part, this.describeOutage(claim));
      const deliveries = await this.deliver(alert, this.alerters);
      if (this.isHeard(deliveries)) {
        await this.stoppedParts.confirmBackTold(part);
      }
      return deliveries;
    });
  }

  /** Notes for each channel that answered whether it works, and tells the others. It does not follow their answers. */
  private async noteChannels(deliveries: readonly ITeamAlertDelivery[]): Promise<void> {
    for (const { alerter, outcome } of deliveries) {
      if (outcome.isDelivered) {
        await this.announceBack(alerter.part);
      } else {
        const others = this.alerters.filter((other) => other !== alerter);
        await this.announceStop(alerter.part, outcome.reason ?? 'not delivered', others);
      }
    }
  }

  /** Sends one message on some channels at the same time, and logs each that left somebody out. */
  private async deliver(
    alert: ITeamAlert,
    alerters: readonly ITeamAlerter[],
  ): Promise<ITeamAlertDelivery[]> {
    const deliveries = await Promise.all(alerters.map((alerter) => this.deliverBy(alerter, alert)));
    for (const { alerter, outcome } of deliveries) {
      if (outcome.reason !== null) {
        this.reportFailure(
          logLine`Status/AlertFailed: the team could not be told by ${alerter.channel}: ${outcome.reason}`,
        );
      }
    }
    return deliveries;
  }

  /** Makes one attempt on one channel. A channel that rejects, against its contract, has failed like any other. */
  private async deliverBy(alerter: ITeamAlerter, alert: ITeamAlert): Promise<ITeamAlertDelivery> {
    try {
      return { alerter, outcome: await alerter.tell(alert) };
    } catch (error) {
      const reason = `failed inside: ${this.describeError(error)}`;
      return { alerter, outcome: { isDelivered: false, reason } };
    }
  }

  /** Runs what needs the database. When it fails, that is logged, and there is nothing more to follow. */
  private async guard(
    part: StatusConfigPart,
    announce: () => Promise<ITeamAlertDelivery[]>,
  ): Promise<ITeamAlertDelivery[]> {
    try {
      return await announce();
    } catch (error) {
      this.reportFailure(
        logLine`Status/AlertFailed: what the team knows of ${part} could not be read or kept: ${this.describeError(error)}`,
      );
      return [];
    }
  }

  /** @returns whether at least one channel took a message. */
  private isHeard(deliveries: readonly ITeamAlertDelivery[]): boolean {
    return deliveries.some(({ outcome }) => outcome.isDelivered);
  }

  /** @returns the message about a part, with the way to the admin. */
  private buildPartAlert(state: string, part: StatusConfigPart, text: string): ITeamAlert {
    const label = statusConfigPartRules.find((rule) => rule.part === part)?.label ?? part;
    return { title: `${state}: ${label}`, text, link: this.adminUrl };
  }

  /** @returns from when to when a part did not work. */
  private describeOutage({ stoppedAtMs, claimedAtMs }: IStoppedPartClaim): string {
    return `It did not work from ${this.formatTime(stoppedAtMs)} to ${this.formatTime(claimedAtMs)}.`;
  }

  /** @returns an instant as `2026-12-29 03:12 UTC`: the team may sit in several time zones. */
  private formatTime(atMs: number): string {
    return `${new Date(atMs).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  }

  /** @returns the name of an error, and never its text, which can hold a secret. */
  private describeError(error: unknown): string {
    return error instanceof Error ? error.name : typeof error;
  }
}
