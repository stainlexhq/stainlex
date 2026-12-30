import type { IClock } from '@stainlex/writer-kit';

import type { MailHeaderFault } from '../enums/mail-header-fault.enum.js';
import type { AdminFormService } from '../services/admin-form.service.js';
import type { AdminPageService } from '../services/admin-page.service.js';
import type { DoctorService } from '../services/doctor.service.js';
import type { MemberService } from '../services/member.service.js';
import type { SendSwitchService } from '../services/send-switch.service.js';
import type { TestEmailService } from '../services/test-email.service.js';
import type { IDoctorFinding } from './i-doctor-finding.js';
import type { IMailTestState } from './i-mail-test-state.js';
import type { IPersonZone } from './i-person-zone.js';
import type { ISignedInMember } from './i-signed-in-member.js';
import type { ITypedForm } from './i-typed-form.js';

/** What the screen needs once `status.yml` has `email` and `subscriberUrl`. */
export interface ITestEmailTools {
  /** Sends the test email, and checks what arrived. */
  testEmails: TestEmailService;
  /** Knows whether a test has passed. */
  sendSwitch: SendSwitchService;
  /** Looks for what else is wrong with the mail. */
  createDoctor: () => DoctorService;
  /** The domain that mail is sent from. */
  senderDomain: string;
}

/** What the screen of the test email works with (F50, design appendix §D). */
export interface ITestEmailScreenParts {
  /** Reads the status page, and answers. */
  pages: AdminPageService;
  /** Knows the address of whoever looks. */
  members: Pick<MemberService, 'listMembers'>;
  /** Draws forms and their fields. */
  forms: AdminFormService;
  /** The only source of now. */
  clock: IClock;
  /** What sends and checks; `null` while subscribers cannot be sent mail at all. */
  tools: ITestEmailTools | null;
}

/** What the screen of the test email draws from. */
export interface ITestEmailView {
  /** Who looks. */
  member: ISignedInMember;
  /** What is known of the test emails. */
  state: IMailTestState;
  /** What else is wrong with the mail. */
  findings: readonly IDoctorFinding[];
  /** The time zone of the person. */
  zone: IPersonZone;
  /** Now. */
  nowMs: number;
  /** The form that was sent, or what stands in it at first. */
  typed: ITypedForm;
  /** What is wrong with the pasted headers. */
  faults: readonly MailHeaderFault[];
}

/** One request to the screen. */
export interface ITestEmailRequest {
  /** What sends and checks. */
  tools: ITestEmailTools;
  /** The request. */
  request: Request;
  /** Who asks. */
  member: ISignedInMember;
}
