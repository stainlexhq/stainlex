import { testEmailPath } from './constants/test-email-path.constant.js';
import type { IAdminHandlerOptions } from './interfaces/i-admin-handler-options.js';
import type { Route } from './interfaces/i-route.js';
import type { IStatusServerModuleParts } from './interfaces/i-status-server-module-parts.js';
import type { ITestEmailScreenParts, ITestEmailTools } from './interfaces/i-test-email-screen.js';
import { DoctorMailService } from './services/doctor-mail.service.js';
import { DoctorService } from './services/doctor.service.js';
import { toSenderAddress } from './services/mail-sender.function.js';
import { SendSwitchService } from './services/send-switch.service.js';
import { TestEmailScreenService } from './services/test-email-screen.service.js';
import { TestEmailService } from './services/test-email.service.js';

/**
 * Builds what says whether subscribers may be sent anything.
 *
 * @param options - the database, and the parts of `status.yml`.
 * @returns the switch; `null` while `status.yml` lets nobody sign up for emails.
 */
export function createSendSwitch({
  email,
  store,
  subscriberUrl,
}: Pick<IAdminHandlerOptions, 'email' | 'store' | 'subscriberUrl'>): SendSwitchService | null {
  return email === undefined || subscriberUrl === undefined
    ? null
    : new SendSwitchService(store.reader, email);
}

/** @returns what sends the test email and checks it; `null` while subscribers cannot be sent mail at all. */
function createTools(
  options: IAdminHandlerOptions,
  sendSwitch: SendSwitchService | null,
  { clock, secretSource, statusModule }: IStatusServerModuleParts,
): ITestEmailTools | null {
  const { adminUrl, doctor, email, mail = null, publicUrl, store, subscriberUrl } = options;
  if (sendSwitch === null || email === undefined || subscriberUrl === undefined) return null;
  if (mail === null || publicUrl === null) return null;
  return {
    sendSwitch,
    senderDomain: toSenderAddress(email.from).replace(/^.*@/, ''),
    testEmails: new TestEmailService({
      ...{ store, clock, secretSource, sendSwitch, email },
      mails: statusModule.createSubscriberMails(),
      mailer: mail.mailer,
      addresses: { publicUrl, subscriberUrl },
      screenUrl: new URL(testEmailPath, adminUrl).href,
    }),
    createDoctor: () =>
      new DoctorService(
        doctor === undefined
          ? []
          : [{ listChecks: () => new DoctorMailService(doctor).listSetUpChecks() }],
      ),
  };
}

/**
 * Builds the screen of the test email (F50, design appendix §D).
 *
 * @param options - what the host sets.
 * @param sendSwitch - knows whether a test has passed.
 * @param screens - what every screen is drawn with.
 * @param parts - the page's rules, the clock and the source of secrets.
 * @returns its lines for the route table.
 */
export function createTestEmailRoutes(
  options: IAdminHandlerOptions,
  sendSwitch: SendSwitchService | null,
  screens: Pick<ITestEmailScreenParts, 'pages' | 'members' | 'forms'>,
  parts: IStatusServerModuleParts,
): readonly Route[] {
  const tools = createTools(options, sendSwitch, parts);
  return new TestEmailScreenService({ ...screens, clock: parts.clock, tools }).buildRoutes();
}
