import {
  ChangeActorKind,
  ChangeTargetKind,
  createStatusModule,
  type IContentRequest,
  type IIncident,
  type IIncidentOpening,
  IncidentState,
  type IStatusContentServices,
} from '@stainlex/status';

import { MemberRole } from '../enums/member-role.enum.js';
import type { IAdminHandlerOptions } from '../interfaces/i-admin-handler-options.js';
import { AdminAccess, type ITestServer } from './admin-access.spec-support.js';
import { readSentForm } from './sent-page.spec-support.js';

const minuteMs = 60_000;

/** The components of the mockups' invented company. */
const componentNames = ['Payments API', 'Webhooks', 'Dashboard'];

/** The admin over a page with components, and people of each role who are signed in, at half a minute past 14:12. */
export class IncidentScreens {
  /** The zone the browser has told, as the admin's script does; `null` for a browser without a script. */
  zoneCookie: string | null = null;

  private changeCount = 0;

  private constructor(
    /** The access rules, the clock and the database under it. */
    readonly access: AdminAccess,
    /** Changes the page as somebody else would, without a screen. */
    readonly content: IStatusContentServices,
    private readonly sendRequest: ITestServer['send'],
    private readonly cookies: ReadonlyMap<string, string>,
  ) {}

  /** Opens the admin, with what its host sets otherwise; close it after the test. */
  static async open(options: Partial<IAdminHandlerOptions> = {}): Promise<IncidentScreens> {
    const access = await AdminAccess.open();
    access.clock.advance(Date.parse('2026-12-29T14:12:30Z') - access.clock.now().getTime());
    const { store } = access.server;
    await store.contentWrites.write({
      seenRevision: null,
      change: {
        ...{ id: 'set-up', pageId: 'page', action: 'create', writtenTexts: [] },
        actor: { kind: ChangeActorKind.host, id: null },
        target: { kind: ChangeTargetKind.page, id: 'page' },
      },
      plan: () =>
        Promise.resolve({
          statements: [
            {
              sql: `INSERT INTO page (id, name, timeZone, settingsJson, suppressionKey)
  VALUES ('page', 'Larkmoor status', 'Europe/London', '{}', 'key')`,
              values: [],
            },
          ],
          replacedTexts: [],
        }),
    });
    const cookies = new Map<string, string>();
    for (const role of Object.values(MemberRole)) {
      cookies.set(role, await access.signIn(role));
    }
    const content = createStatusModule(access.parts).createContentServices(store);
    const screens = new IncidentScreens(access, content, await access.openAdmin(options), cookies);
    for (const name of componentNames) {
      await content.components.create(screens.asMember('owner'), { name });
    }
    return screens;
  }

  /** Closes the database and deletes it. */
  close(): Promise<void> {
    return this.access.close();
  }

  /** Lets time pass. */
  wait(minutes: number): void {
    this.access.clock.advance(minutes * minuteMs);
  }

  /** @returns a request of somebody who looked at nothing, for a change without a screen. */
  asMember(id: string, kind = ChangeActorKind.member): IContentRequest {
    this.changeCount += 1;
    return {
      seenRevision: null,
      change: {
        id: `other-${String(this.changeCount)}`,
        pageId: 'page',
        actor: { kind, id: kind === ChangeActorKind.member ? id : null },
      },
    };
  }

  /** @returns the field with the status of a component. */
  async findPart(name: string): Promise<string> {
    const components = await this.content.components.listWithArchived('page');
    return `part-${components.find((one) => one.name === name)?.id ?? ''}`;
  }

  /** Opens an incident without a screen, and gives its address. */
  async openIncident(
    parts: Partial<IIncidentOpening> = {},
    kind = ChangeActorKind.member,
  ): Promise<string> {
    const { target } = await this.content.incidents.open(this.asMember('owner', kind), {
      state: IncidentState.investigating,
      name: 'Some card payments are failing',
      message: 'We are looking into it.',
      ...parts,
    });
    return `/incidents/${target.id}`;
  }

  /** Makes a draft as the monitor will. */
  openDraft(parts: Partial<IIncidentOpening> = {}): Promise<string> {
    const draft = {
      state: IncidentState.draft,
      name: 'Problem with Payments API',
      message: 'We are looking into a problem with Payments API.',
      ...parts,
    };
    return this.openIncident(draft, ChangeActorKind.monitor);
  }

  /** @returns the incident at an address; it must be there. */
  async read(address: string): Promise<IIncident> {
    const { pathname } = new URL(address, 'https://admin.example.com');
    const id = pathname.replace('/incidents/', '');
    const incident = await this.content.incidents.read('page', id);
    if (incident === null) {
      throw new Error(`there is no ${address}`);
    }
    return incident;
  }

  /** Opens a screen and gives the answer. */
  request(path: string, role: string = MemberRole.editor): Promise<Response> {
    return this.sendRequest({ path, cookie: this.buildCookie(role) });
  }

  /** Opens a screen and gives its HTML. */
  async open(path: string, role: string = MemberRole.editor): Promise<string> {
    return (await this.request(path, role)).text();
  }

  /** Sends a form as it is. */
  send(path: string, form: URLSearchParams, role: string = MemberRole.editor): Promise<Response> {
    return this.sendRequest({ method: 'POST', path, form, cookie: this.buildCookie(role) });
  }

  /**
   * Fills in a form of a page that is open, and sends it without a script.
   *
   * @param html - the page.
   * @param marker - markup that stands in that form alone.
   * @param values - what the person changes, the pressed button included.
   * @returns the answer.
   */
  submit(
    html: string,
    marker: string,
    values: Readonly<Record<string, string>>,
  ): Promise<Response> {
    const { path, form } = fillForm(html, marker, values);
    return this.send(path, form);
  }

  /** Goes on where an answer leads, as a browser does. */
  async follow(response: Response): Promise<string> {
    const path = response.headers.get('Location');
    if (response.status !== 303 || path === null) {
      throw new Error(`answered with ${String(response.status)}`);
    }
    return this.open(path);
  }

  /** @returns the cookies of the browser of somebody with a role. */
  private buildCookie(role: string): string {
    const session = this.cookies.get(role) ?? '';
    return this.zoneCookie === null ? session : `${session}; stainlex_zone=${this.zoneCookie}`;
  }
}

/** Fills in a form of a page, without sending it. */
export function fillForm(
  html: string,
  marker: string,
  values: Readonly<Record<string, string>>,
): ReturnType<typeof readSentForm> {
  const sent = readSentForm(html, marker);
  for (const [name, value] of Object.entries(values)) {
    sent.form.set(name, value);
  }
  return sent;
}
