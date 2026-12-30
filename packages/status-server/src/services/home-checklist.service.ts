import { homeWords } from '../constants/home-words.constant.js';
import { testEmailPath } from '../constants/test-email-path.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import type { IHomeScreenParts } from '../interfaces/i-home-screen-parts.js';
import type { ISetUpStep } from '../interfaces/i-set-up-step.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import { renderIcon } from './admin-icon.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { checklist: words } = homeWords;

/**
 * What is left of the set-up, on Home until it is done (F50, design part 2 §9.1).
 *
 * @remarks
 * A step joins `listSteps` with the task that builds what it leads to: the monitor and the drill are not
 * here yet. Backups stay on it for as long as `backupTo` is empty (part 3 §16.2).
 */
export class HomeChecklistService {
  /** @param parts - what Home is built from. */
  constructor(
    private readonly parts: Pick<
      IHomeScreenParts,
      'members' | 'hasTeamAlerts' | 'hasBackups' | 'sendSwitch'
    >,
  ) {}

  /**
   * Draws the list.
   *
   * @param member - who looks. Each step is an owner's to do, so nobody else sees them.
   * @returns the panel; nothing once every step is done.
   */
  async renderChecklist({ role }: ISignedInMember): Promise<SafeHtml | string> {
    if (role !== MemberRole.owner) {
      return '';
    }
    const steps = await this.listSteps();
    const open = steps.filter(({ isDone }) => !isDone);
    if (open.length === 0) {
      return '';
    }
    const done = steps.filter(({ isDone }) => isDone);
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${words.title}</h2><span class="small muted">${words.left(open.length, steps.length)}</span></div>
<ul class="rows">${open.map(renderOpenStep)}${done.map(({ doneTitle }) => safeHtml`<li class="done">${renderIcon('ok')}${doneTitle}</li>`)}</ul>
</section>`;
  }

  private async listSteps(): Promise<ISetUpStep[]> {
    const people = await this.parts.members.listMembers();
    const owners = people.filter(
      ({ role, disabledAt }) => role === MemberRole.owner && disabledAt === null,
    );
    return [
      {
        ...{ title: words.owner, text: words.ownerText, doneTitle: words.ownerDone },
        isDone: owners.length > 1,
        path: '/people',
      },
      {
        ...{ title: words.alerts, text: words.alertsText, doneTitle: words.alertsDone },
        isDone: this.parts.hasTeamAlerts,
        path: null,
      },
      {
        ...{ title: words.backups, text: words.backupsText, doneTitle: words.backupsDone },
        isDone: this.parts.hasBackups,
        path: null,
      },
      ...(await this.listMailSteps()),
    ];
  }

  /** @returns the test email, which only a page has whose readers can sign up for emails. */
  private async listMailSteps(): Promise<ISetUpStep[]> {
    const { sendSwitch } = this.parts;
    if (sendSwitch === null) return [];
    return [
      {
        ...{ title: words.testEmail, text: words.testEmailText, doneTitle: words.testEmailDone },
        isDone: await sendSwitch.isOn(),
        path: testEmailPath,
      },
    ];
  }
}

/** @returns a step to do, with a link where the admin has a screen for it. */
function renderOpenStep({ title, text, path }: ISetUpStep): SafeHtml {
  return path === null
    ? safeHtml`<li><div><span class="row-title">${title}</span><p>${text}</p></div></li>
`
    : safeHtml`<li><div><a class="row-title" href="${path}">${title}</a><p>${text}</p></div>${renderIcon('chevron')}</li>
`;
}
