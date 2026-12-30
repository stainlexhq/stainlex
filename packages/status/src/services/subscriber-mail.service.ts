import { componentStatusesFromWorst } from '../constants/component-statuses.constant.js';
import { mailTonesByStatus } from '../constants/mail-tones.constant.js';
import { mailWords } from '../constants/mail-words.constant.js';
import { pageWords } from '../constants/page-words.constant.js';
import { EventKind } from '../enums/event-kind.enum.js';
import { MailKind } from '../enums/mail-kind.enum.js';
import { MailTone } from '../enums/mail-tone.enum.js';
import { NoticeKind } from '../enums/notice-kind.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { IEventMailRequest } from '../interfaces/i-event-mail-request.js';
import type { ILeaveHeaders } from '../interfaces/i-leave-headers.js';
import type { ILinkMailRequest } from '../interfaces/i-link-mail-request.js';
import type { IMailContent } from '../interfaces/i-mail-content.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteEventUpdate } from '../interfaces/i-site-event-update.js';
import type { IStatusMail } from '../interfaces/i-status-mail.js';
import type { ISubscriberMailRequest } from '../interfaces/i-subscriber-mail-request.js';
import type { ITestMailRequest } from '../interfaces/i-test-mail-request.js';
import { toLeaveHeaders } from './leave-headers.function.js';
import {
  toEarlierUpdate,
  toEventFacts,
  toNewestHeading,
  toPreheader,
} from './mail-event-words.function.js';
import type { MailHtmlService } from './mail-html.service.js';
import type { MailTextService } from './mail-text.service.js';
import { toPlace } from './page-shell.service.js';
import type { PageTimeService } from './page-time.service.js';

/** The tone of a mail by its kind, where the kind says it all: the work is done, or it will not be. */
const tonesByKind: Readonly<Partial<Record<MailKind, MailTone>>> = {
  [MailKind.resolved]: MailTone.ok,
  [MailKind.ended]: MailTone.ok,
  [MailKind.cancelled]: MailTone.unknown,
};

/** The words of a mail with one link, by its kind. */
const linkMailWords = {
  [NoticeKind.confirm]: mailWords.confirm,
  [NoticeKind.manage]: mailWords.manage,
  [NoticeKind.welcomeTest]: mailWords.test,
};

/** @returns a name on one line: a line break in it would end a header and start another. */
function toOneLine(name: string): string {
  return name.replaceAll(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim();
}

/**
 * Makes the email that a subscriber gets (F50, design part 2 §10.2, task 1792). **This is the one place that says what a mail
 * looks like and says:** the sender of task 1790 calls {@link compose} and sends what it returns, and nothing else.
 *
 * @remarks
 * - **One message for one person,** with the subscriber's own links: to change what they get, and to leave. Every mail to a
 *   subscriber carries the two headers of RFC 8058 (`toLeaveHeaders`); the mail that asks a stranger to confirm has none,
 *   since nobody is signed up yet.
 * - **It tracks nothing.** No picture of ours, no counter, no link through an address of ours that counts clicks.
 * - **The words are the page's** (`pageWords`) and `mailWords`; the times are the page's, in its zone.
 * - **No clock.** It writes the moments it is given.
 */
export class SubscriberMailService {
  /**
   * @param times - writes days and times as the page does.
   * @param html - draws the HTML.
   * @param text - writes the text.
   */
  constructor(
    private readonly times: PageTimeService,
    private readonly html: MailHtmlService,
    private readonly text: MailTextService,
  ) {}

  /**
   * Makes one mail.
   *
   * @param request - what to tell whom.
   * @returns the mail, with its HTML, its text and, for a subscriber, the two headers by which a mail program leaves.
   */
  compose(request: ISubscriberMailRequest): IStatusMail {
    return 'event' in request ? this.composeEventMail(request) : this.composeLinkMail(request);
  }

  /** @returns the mail with a link of the person's own. Nothing in it comes from whoever typed the address. */
  private composeLinkMail(request: ILinkMailRequest | ITestMailRequest): IStatusMail {
    const { address, kind, linkToken, page } = request;
    const words = linkMailWords[kind];
    const name = toOneLine(page.name);
    const content: IMailContent = {
      subject: words.subject(name),
      preheader: words.request(name),
      pageName: name,
      pageUrl: page.url,
      logoUrl: page.logoUrl,
      accentColour: page.accentColour,
      tone: MailTone.unknown,
      stateWord: '',
      title: words.title,
      lead: words.request(name),
      facts: [],
      newest: null,
      earlier: [],
      action: {
        label: words.button,
        url:
          'screenUrl' in request
            ? request.screenUrl
            : new URL(`/${kind}/${linkToken}`, page.subscriberUrl).href,
      },
      afterAction: words.notYou,
      reason: null,
      footerLinks: [],
      timeNote: null,
    };
    return this.finish(
      address,
      content,
      kind === NoticeKind.confirm ? null : toLeaveHeaders(page.subscriberUrl, linkToken),
    );
  }

  /** @returns the mail about an event, for one subscriber. */
  private composeEventMail(request: IEventMailRequest): IStatusMail {
    const { page, subscriber } = request;
    const headers = toLeaveHeaders(page.subscriberUrl, subscriber.linkToken);
    const manage = new URL(`/manage/${subscriber.linkToken}`, page.subscriberUrl).href;
    const content = this.toEventContent(request);
    return this.finish(
      subscriber.address,
      {
        ...content,
        reason: mailWords.footer.reason(
          subscriber.address,
          content.pageName,
          subscriber.componentNames,
        ),
        footerLinks: [
          { label: mailWords.footer.manage, url: manage },
          { label: mailWords.footer.leave, url: headers['List-Unsubscribe'].slice(1, -1) },
        ],
      },
      headers,
    );
  }

  /** @returns the mail drawn both ways. */
  private finish(to: string, content: IMailContent, headers: ILeaveHeaders | null): IStatusMail {
    return {
      to,
      subject: content.subject,
      text: this.text.render(content),
      html: this.html.render(content),
      ...(headers === null ? {} : { headers }),
    };
  }

  /** @returns what a mail about an event says, but not why this person gets it. */
  private toEventContent({ event, kind, page, update }: IEventMailRequest): IMailContent {
    const mailKind = this.resolveKind(kind, event, update);
    const { timeZone } = page;
    const earlier = event.updates.slice(event.updates.indexOf(update) + 1);
    const name = toOneLine(page.name);
    const title = toOneLine(event.name);
    return {
      subject: `${mailWords.kinds[mailKind]}: ${title} (${name})`,
      preheader: toPreheader(update.text),
      pageName: name,
      pageUrl: page.url,
      logoUrl: page.logoUrl,
      accentColour: page.accentColour,
      tone: tonesByKind[mailKind] ?? this.resolveTone(event),
      stateWord:
        mailKind === MailKind.reminder
          ? mailWords.reminderState
          : pageWords.eventStates[update.state],
      title,
      lead: mailKind === MailKind.reminder ? mailWords.reminderLead : null,
      facts: toEventFacts(event, mailKind, timeZone, this.times),
      newest: { heading: toNewestHeading(update, timeZone, this.times), text: update.text },
      earlier: earlier.map((entry) => toEarlierUpdate(entry, update, timeZone, this.times)),
      action: {
        label: mailWords.viewEvent,
        url: `${page.url}/incidents/${encodeURIComponent(event.id)}`,
      },
      afterAction: null,
      reason: null,
      footerLinks: [],
      timeNote: pageWords.shell.timeZone(
        toPlace(timeZone),
        this.times.formatZone(update.displayAtMs, timeZone),
      ),
    };
  }

  /** @returns which of the kinds of mail this is. */
  private resolveKind(kind: NoticeKind, event: ISiteEvent, update: ISiteEventUpdate): MailKind {
    if (kind === NoticeKind.reminder) return MailKind.reminder;
    const isFirst = event.updates.at(-1) === update;
    if (event.kind === EventKind.incident) {
      if (update.state === PublicEventState.resolved) return MailKind.resolved;
      return isFirst ? MailKind.newIncident : MailKind.update;
    }
    const byState: Readonly<Partial<Record<PublicEventState, MailKind>>> = {
      [PublicEventState.inProgress]: MailKind.begun,
      [PublicEventState.completed]: MailKind.ended,
      [PublicEventState.cancelled]: MailKind.cancelled,
    };
    return byState[update.state] ?? (isFirst ? MailKind.planned : MailKind.update);
  }

  /** @returns the tone of the worst status the event claims; neutral for an event that names no component. */
  private resolveTone({ components, kind }: ISiteEvent): MailTone {
    if (kind === EventKind.maintenance) return MailTone.maintenance;
    const worst = componentStatusesFromWorst.find((status) =>
      components.some((component) => component.status === status),
    );
    return worst === undefined ? MailTone.unknown : mailTonesByStatus[worst];
  }
}
