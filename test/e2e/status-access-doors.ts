import type { IAdminHandlerOptions } from '../../packages/status-server/src/interfaces/i-admin-handler-options.js';
import { MemberRole } from '../../packages/status-server/src/enums/member-role.enum.js';
import type { AdminAccess } from '../../packages/status-server/src/test-support/admin-access.spec-support.js';
import type { IAdminState } from './status-access-screens.ts';
import type { AdminVisitor } from './status-access-visitor.ts';

/** An app at a provider. No test here signs in with one: the buttons are what counts. */
const app = { clientId: 'client', clientSecret: 'not-a-secret', newMembers: 'viewer' };

/** An admin with every way to sign in, whose mails go nowhere. */
export const doorOptions = {
  signIn: {
    google: { ...app, domain: 'example.com' },
    github: { ...app, organization: 'larkmoor' },
    oidc: { ...app, name: 'Okta', issuer: 'https://acme.okta.example.com/' },
    emailLink: true,
  } as unknown as NonNullable<IAdminHandlerOptions['signIn']>,
  mail: {
    mailer: { send: (): Promise<never> => Promise.reject(new Error('No mail in this test')) },
    runAfterAnswer: (): void => undefined,
  },
} satisfies Partial<IAdminHandlerOptions>;

/** Forgets who is signed in. */
async function signOut({ browser }: AdminVisitor): Promise<void> {
  await browser.send('Network.clearBrowserCookies', {});
}

/** Opens a new sign-in link, with the button that uses it. */
async function openLink(
  access: AdminAccess,
  visitor: AdminVisitor,
  role: MemberRole,
): Promise<string> {
  await signOut(visitor);
  const { address } = await access
    .buildServerModule()
    .createSignInLinkService(access.server.store)
    .createLink({ email: `${role}@example.com`, adminUrl: visitor.address });
  await visitor.browser.goTo('about:blank');
  await visitor.browser.goTo(address);
  return address;
}

/**
 * Signs somebody in with a link of the host.
 *
 * @param access - the database with the members.
 * @param visitor - the browser.
 * @param role - the member, whose name is their role.
 */
export async function signInWithLink(
  access: AdminAccess,
  visitor: AdminVisitor,
  role: MemberRole,
): Promise<void> {
  await openLink(access, visitor, role);
  await visitor.submit('.door button');
}

/**
 * Lists the pages for somebody who is not signed in, and those that say no.
 *
 * @param access - the database with the members.
 * @returns the pages.
 */
export function listDoorStates(access: AdminAccess): IAdminState[] {
  return [
    {
      name: 'Sign in',
      visit: async (visitor): Promise<void> => {
        await signOut(visitor);
        await visitor.open('/sign-in');
        await visitor.unfold('.door details');
      },
    },
    {
      name: 'Check your mail',
      visit: async (visitor): Promise<void> => {
        await signOut(visitor);
        await visitor.open('/sign-in');
        await visitor.submit('form:has([type="email"]) button', { email: 'ines@example.com' });
      },
    },
    {
      name: 'Sign-in link',
      visit: async (visitor): Promise<void> => {
        await openLink(access, visitor, MemberRole.editor);
      },
    },
    {
      name: 'Sign-in link, used already',
      visit: async (visitor): Promise<void> => {
        const address = await openLink(access, visitor, MemberRole.editor);
        await visitor.submit('.door button');
        await signOut(visitor);
        await visitor.browser.goTo('about:blank');
        await visitor.browser.goTo(address);
      },
    },
    {
      name: 'Signed out while writing',
      visit: async (visitor): Promise<void> => {
        await signInWithLink(access, visitor, MemberRole.editor);
        await visitor.open('/incidents/new');
        await signOut(visitor);
        await visitor.submit('form[data-incident] .form-send .button', {
          ...{ name: 'Payments fail', message: 'We are looking into it.' },
        });
      },
    },
    {
      name: 'For owners only',
      visit: async (visitor): Promise<void> => {
        await signInWithLink(access, visitor, MemberRole.viewer);
        await visitor.open('/people');
      },
    },
  ];
}

/**
 * Lists the set-up in its order. It needs a database without a page.
 *
 * @param access - the database with the members.
 * @returns the steps.
 */
export function listSetUpStates(access: AdminAccess): IAdminState[] {
  const button = '.set-up-form > .button';
  return [
    {
      name: 'Set-up',
      visit: async (visitor): Promise<void> => {
        await signInWithLink(access, visitor, MemberRole.owner);
        await visitor.open('/set-up');
        await visitor.unfold('.door details');
      },
    },
    {
      name: 'Set-up, with errors',
      visit: async (visitor): Promise<void> => {
        await visitor.open('/set-up');
        await visitor.submit(button, { name: ' ', components: ' ' });
      },
    },
    {
      name: 'Set-up, done',
      visit: async (visitor): Promise<void> => {
        await visitor.open('/set-up');
        await visitor.submit(button, {
          name: 'Larkmoor status',
          components: 'Website\nPayments API',
        });
      },
    },
    {
      name: 'Set-up, done before',
      visit: (visitor): Promise<void> => visitor.open('/set-up'),
    },
  ];
}
