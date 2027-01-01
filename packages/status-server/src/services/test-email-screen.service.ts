import { type IStatusMailOutcome, StatusMailVerdict } from '@stainlex/status';

import { subscriberScreenWords } from '../constants/subscriber-screen-words.constant.js';
import { subscribersPath } from '../constants/subscribers-path.constant.js';
import { testEmailPath } from '../constants/test-email-path.constant.js';
import { testEmailWords as words } from '../constants/test-email-words.constant.js';
import type { MailHeaderFault } from '../enums/mail-header-fault.enum.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IAdminMessage } from '../interfaces/i-admin-message.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import type {
  ITestEmailRequest,
  ITestEmailScreenParts,
  ITestEmailView,
} from '../interfaces/i-test-email-screen.js';
import { renderMessage } from './admin-message.function.js';
import { renderZoneMarker, resolvePersonZone } from './person-zone.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readText, requireText } from './sent-form.function.js';
import { toSubscriberAddress } from './subscriber-address.function.js';
import { TestEmailContentService } from './test-email-content.service.js';
import { emptyForm, toFaultyForm } from './typed-form.function.js';

/** What the screen has whatever it shows. It belongs to that of the subscribers. */
const frame = {
  ...{ title: words.title, menuPath: subscribersPath, actions: null },
  back: { path: subscribersPath, label: subscriberScreenWords.title },
} as const;

/** What the last action did, by the word in the address after it. */
const doneMessages: ReadonlyMap<string, IAdminMessage> = new Map<string, IAdminMessage>([
  ['sent', { tone: 'done', ...words.sent }],
  ['late', { tone: 'ask', ...words.sentLate }],
  ['passed', { tone: 'done', title: words.passed.title, text: words.passed.text }],
]);

/**
 * The screen on which an owner proves with one test email that people can leave with one click, and so switches the mail to
 * subscribers on (F50, design part 2 §10.2, appendix §D).
 */
export class TestEmailScreenService {
  private readonly content: TestEmailContentService;

  /** @param parts - what the screen works with. */
  constructor(private readonly parts: ITestEmailScreenParts) {
    this.content = new TestEmailContentService(parts.forms);
  }

  /** @returns the lines for the route table. */
  buildRoutes(): readonly Route[] {
    const screen = {
      path: testEmailPath,
      role: MemberRole.owner,
      scope: RouteScope.session,
    } as const;
    return [
      {
        ...screen,
        method: 'GET',
        limit: RouteLimit.read,
        handle: (request, context) => this.show(request, context),
      },
      {
        ...screen,
        method: 'POST',
        limit: RouteLimit.write,
        isRecentSignInNeeded: true,
        handle: (request, context) => this.act(request, context),
      },
    ];
  }

  private async show(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const { members, tools } = this.parts;
    if (tools === null) return this.showNotSetUp(member);
    const done = doneMessages.get(new URL(request.url).searchParams.get('done') ?? '');
    const own = (await members.listMembers()).find(({ id }) => id === member.id);
    const typed = { ...emptyForm, values: new Map([['address', own?.email ?? '']]) };
    const message = done === undefined ? '' : renderMessage(done);
    return this.draw(
      { tools, request, member },
      { typed },
      safeHtml`${renderZoneMarker()}${message}`,
    );
  }

  private async act(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const { tools } = this.parts;
    if (tools === null) return this.showNotSetUp(member);
    const form = await request.formData();
    return requireText(form, 'action', /^(?:send|check)$/) === 'send'
      ? this.send({ tools, request, member }, readText(form, 'address'))
      : this.check({ tools, request, member }, readText(form, 'headers'));
  }

  private async send(sent: ITestEmailRequest, typedAddress: string): Promise<Response> {
    const { pages } = this.parts;
    const values = new Map([['address', typedAddress]]);
    const address = toSubscriberAddress(typedAddress);
    if (address === null) {
      return this.draw(sent, { typed: toFaultyForm(values, 'address', words.send.addressError) });
    }
    const { brand, timeZone } = await pages.requirePage();
    const outcome = await sent.tools.testEmails.send(address, { ...brand, timeZone });
    if (outcome.verdict === StatusMailVerdict.accepted) {
      return pages.toRedirect(testEmailPath, { done: 'sent' });
    }
    return outcome.verdict === StatusMailVerdict.uncertain
      ? pages.toRedirect(testEmailPath, { done: 'late' })
      : this.draw(
          sent,
          { typed: { ...emptyForm, values } },
          renderMessage(describeRefusal(outcome)),
        );
  }

  private async check(sent: ITestEmailRequest, pasted: string): Promise<Response> {
    const { sendSwitch, senderDomain, testEmails } = sent.tools;
    const { waiting } = await sendSwitch.readState();
    // Somebody else was faster, or the sender in status.yml is another one now: the screen says how it stands.
    if (waiting === null) return this.parts.pages.toRedirect(testEmailPath, { done: 'before' });
    const faults = await testEmails.check(waiting, pasted);
    if (faults.length === 0) return this.parts.pages.toRedirect(testEmailPath, { done: 'passed' });
    const values = new Map([
      ['headers', pasted],
      ['address', waiting.address],
    ]);
    const messages = faults.map((fault, index) => renderFault(fault, senderDomain, index > 0));
    return this.draw(sent, { typed: { ...emptyForm, values }, faults }, safeHtml`${messages}`);
  }

  /** Answers with the screen: 422 for a form that did not do its work. */
  private async draw(
    { member, request, tools }: ITestEmailRequest,
    { faults = [], typed }: Pick<ITestEmailView, 'typed'> & Partial<ITestEmailView>,
    message: SafeHtml | string = '',
  ): Promise<Response> {
    const { clock, pages } = this.parts;
    const page = await pages.requirePage();
    const [state, report] = await Promise.all([
      tools.sendSwitch.readState(),
      tools.createDoctor().run(),
    ]);
    const content = this.content.renderContent({
      ...{ member, state, typed, faults },
      findings: report.checks.flatMap(({ findings }) => findings),
      zone: resolvePersonZone(request, page.timeZone),
      nowMs: clock.now().getTime(),
    });
    const screen = {
      ...{ ...frame, member, message, content },
      state: this.content.renderState(state.passedAt !== null),
      ...(state.passedAt === null ? { note: safeHtml`${words.whyOff}` } : {}),
    };
    return pages.toResponse(page, screen, request.method === 'POST' ? 422 : 200);
  }

  private async showNotSetUp(member: ISignedInMember): Promise<Response> {
    const { pages } = this.parts;
    return pages.toResponse(await pages.requirePage(), {
      ...{ ...frame, member },
      state: this.content.renderState(false),
      content: renderMessage({ tone: 'ask', isQuiet: true, ...words.notSetUp }),
    });
  }
}

/** @returns what is wrong, and what to do. The first of several has the focus. */
function renderFault(fault: MailHeaderFault, domain: string, isQuiet: boolean): SafeHtml {
  const { nextStep: text, problem: title } = words.faults[fault](domain);
  return renderMessage({ tone: 'bad', title, text, isQuiet });
}

/** @returns why the test email did not go out, in the provider's words, and what to do. */
function describeRefusal({ reason, verdict }: IStatusMailOutcome): IAdminMessage {
  const { notNow, refused, title } = words.notSent;
  const said = (reason ?? '').replace(/\.$/, '');
  const text = verdict === StatusMailVerdict.pause ? refused(said) : notNow(said);
  return { tone: 'bad', title, text };
}
