import { testEmailPath } from '../constants/test-email-path.constant.js';
import { testEmailWords as words } from '../constants/test-email-words.constant.js';
import { MailHeaderFault } from '../enums/mail-header-fault.enum.js';
import type { IAdminForm } from '../interfaces/i-admin-form.js';
import type { IDoctorFinding } from '../interfaces/i-doctor-finding.js';
import type { ISentMailTest } from '../interfaces/i-mail-test-state.js';
import type { ITestEmailView } from '../interfaces/i-test-email-screen.js';
import type { AdminFormService } from './admin-form.service.js';
import { renderIcon } from './admin-icon.function.js';
import { renderPanel } from './incident-facts.function.js';
import { formatClockBeside, formatDayAndClock } from './incident-time.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { renderSignInAgain } from './sign-in-again.function.js';
import { toFieldState } from './typed-form.function.js';

/** The faults after which the same email only has to be copied again. */
const copyFaults: ReadonlySet<MailHeaderFault> = new Set([
  MailHeaderFault.notHeaders,
  MailHeaderFault.otherEmail,
]);

/** Draws what is under the heading of the screen "Email to subscribers" (F50, design part 2 §10.2): always the one next step. */
export class TestEmailContentService {
  /** @param forms - draws the forms. */
  constructor(private readonly forms: AdminFormService) {}

  /** @returns the mark and the word that say whether mail goes out. */
  renderState(isOn: boolean): SafeHtml {
    return isOn
      ? safeHtml`<span class="state state-ok">${renderIcon('ok')}${words.on}</span>`
      : safeHtml`<span class="state">${renderIcon('unknown')}${words.off}</span>`;
  }

  /**
   * Draws the screen.
   *
   * @param view - what it draws from.
   * @returns the next step, then what else is wrong.
   */
  renderContent(view: ITestEmailView): SafeHtml {
    const { findings, member, state } = view;
    const steps = member.hasRecentSignIn
      ? this.renderSteps(view)
      : renderSignInAgain(testEmailPath);
    return safeHtml`<div class="stack">${state.passedAt === null ? '' : this.renderProof(view, state.passedAt)}${steps}${findings.length === 0 ? '' : this.renderFindings(findings)}</div>`;
  }

  /** @returns the headers to paste once an email is on its way, with the form for another one folded away; else that form. */
  private renderSteps(view: ITestEmailView): SafeHtml {
    const { faults, state, typed } = view;
    const { again, title } = words.send;
    if (state.waiting === null && state.passedAt === null) {
      return this.forms.renderForm({ ...this.toSendForm(view), title });
    }
    const isOpen = typed.errors.has('address') || faults.some((fault) => !copyFaults.has(fault));
    return safeHtml`${state.waiting === null ? '' : this.renderPasteForm(view, state.waiting)}${this.forms.renderFoldedForm(again, this.toSendForm(view), isOpen)}`;
  }

  private toSendForm({ member, state, typed }: ITestEmailView): Omit<IAdminForm, 'title'> {
    const { address: label, addressHint: hint, button, consequence } = words.send;
    const value = typed.values.get('address') ?? '';
    return {
      ...{ path: testEmailPath, member, consequence, buttonLabel: button },
      isSecondary: state.waiting !== null || state.passedAt !== null,
      hiddenFields: new Map([['action', 'send']]),
      sections: [
        this.forms.renderTextField({
          ...toFieldState(typed, 'address'),
          ...{ label, hint, value, isRequired: true },
        }),
      ],
    };
  }

  private renderPasteForm(view: ITestEmailView, { address, sentAt }: ISentMailTest): SafeHtml {
    const { member, nowMs, typed, zone } = view;
    const { button, consequence, field, fieldHint, how, programs, title, where } = words.paste;
    const steps = programs.map(
      ([name, step]) => safeHtml`<div><dt>${name}</dt><dd>${step}</dd></div>`,
    );
    const time = formatClockBeside(sentAt, nowMs, zone.zoneId);
    return this.forms.renderForm({
      ...{ path: testEmailPath, member, title, consequence, buttonLabel: button },
      hiddenFields: new Map([['action', 'check']]),
      sections: [
        safeHtml`<p>${where(address, time)}</p><p>${how}</p><dl class="details">${steps}</dl>`,
        this.forms.renderTextArea({
          ...toFieldState(typed, 'headers'),
          ...{ label: field, hint: fieldHint, value: typed.values.get('headers') ?? '' },
          ...{ isRequired: true, rowCount: 8, isCode: true },
        }),
      ],
    });
  }

  private renderProof({ nowMs, zone }: ITestEmailView, passedAt: number): SafeHtml {
    const time = formatDayAndClock(passedAt, nowMs, zone.zoneId);
    const { panel, proof } = words.passed;
    return renderPanel(panel, safeHtml`<div class="form-section"><p>${proof(time)}</p></div>`);
  }

  private renderFindings(findings: readonly IDoctorFinding[]): SafeHtml {
    const rows = findings.map(
      ({ nextStep, problem }) =>
        safeHtml`<li><div><span class="row-title">${problem}</span><p>${nextStep.replaceAll('`', '')}</p></div></li>
`,
    );
    return renderPanel(words.alsoRight, safeHtml`<ul class="rows">${rows}</ul>`);
  }
}
