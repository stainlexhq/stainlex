import {
  ChangeActorKind,
  ChangeTargetKind,
  type ComponentStatus,
  createStatusModule,
  type IComponent,
  type IContentRequest,
  IncidentState,
  type IStatusContentServices,
} from '@stainlex/status';

import { MemberRole } from '../enums/member-role.enum.js';
import type { IAdminHandlerOptions } from '../interfaces/i-admin-handler-options.js';
import { AdminAccess, type ITestServer } from './admin-access.spec-support.js';
import { readSentForm } from './sent-page.spec-support.js';

/** The parts of the mockups' invented company, by group; those of `null` stand by themselves, last. */
const parts: ReadonlyArray<readonly [string | null, readonly string[]]> = [
  ['Payments', ['Payments API', 'Checkout page', 'Refunds']],
  ['For your team', ['Dashboard', 'Reports']],
  [null, ['Webhooks', 'Sandbox']],
];

/** The admin with the mockups' components, and people of each role who are signed in. */
export class ComponentScreens {
  private changeCount = 0;

  private constructor(
    /** The access rules, the clock and the database under it. */
    readonly access: AdminAccess,
    /** Changes the page as somebody else would, without a screen. */
    readonly content: IStatusContentServices,
    private readonly sendRequest: ITestServer['send'],
    private readonly cookies: ReadonlyMap<string, string>,
  ) {}

  /**
   * Opens an admin whose page has the mockups' components; close it after the test.
   *
   * @param options - what the host sets otherwise.
   * @param startMs - when the people sign in; without it, at the clock's own start.
   */
  static async open(
    options: Partial<IAdminHandlerOptions> = {},
    startMs?: number,
  ): Promise<ComponentScreens> {
    const access = await AdminAccess.open();
    if (startMs !== undefined) access.clock.advance(startMs - access.clock.now().getTime());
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
    const screens = new ComponentScreens(access, content, await access.openAdmin(options), cookies);
    await screens.addParts();
    return screens;
  }

  /** Closes the database and deletes it. */
  close(): Promise<void> {
    return this.access.close();
  }

  /** @returns a request of a member who looked at nothing, for a change without a screen. */
  asMember(id: string): IContentRequest {
    this.changeCount += 1;
    return {
      seenRevision: null,
      change: {
        id: `other-${String(this.changeCount)}`,
        pageId: 'page',
        actor: { kind: ChangeActorKind.member, id },
      },
    };
  }

  /** @returns a component by its name, also when it was archived. */
  async find(name: string): Promise<IComponent> {
    const components = await this.content.components.listWithArchived('page');
    const component = components.find((candidate) => candidate.name === name);
    if (component === undefined) {
      throw new Error(`there is no ${name}`);
    }
    return component;
  }

  /** @returns the id of a group by its name. */
  async findGroupId(name: string): Promise<string> {
    const groups = await this.content.componentGroups.list('page');
    return groups.find((group) => group.name === name)?.id ?? '';
  }

  /** @returns the names of the components on the page, in its order. */
  async listNames(): Promise<string[]> {
    return (await this.content.components.list('page')).map(({ name }) => name);
  }

  /** Opens an incident that claims a status for a component, as the incident's screen will. */
  async openIncident(
    name: string,
    componentName: string,
    status: ComponentStatus,
  ): Promise<string> {
    const { id } = await this.find(componentName);
    const { target } = await this.content.incidents.open(this.asMember('owner'), {
      state: IncidentState.investigating,
      name,
      message: 'We are looking into it.',
      components: [{ id, status }],
    });
    return target.id;
  }

  /** Opens a screen and gives the answer. */
  request(
    path: string,
    role: string = MemberRole.editor,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    return this.sendRequest({ path, headers, cookie: this.cookies.get(role) ?? '' });
  }

  /** Opens a screen and gives its HTML. */
  async openScreen(path: string, role: string = MemberRole.editor): Promise<string> {
    return (await this.request(path, role)).text();
  }

  /** Sends a form as it is. */
  send(
    path: string,
    form: URLSearchParams | FormData,
    role: string = MemberRole.editor,
  ): Promise<Response> {
    return this.sendRequest({ method: 'POST', path, form, cookie: this.cookies.get(role) ?? '' });
  }

  /**
   * Fills in a form of a page that is open, and sends it without a script.
   *
   * @param html - the page.
   * @param marker - markup that stands in that form alone.
   * @param values - what the person changes, the pressed button included; `null` takes a tick away.
   * @returns the answer.
   */
  submit(
    html: string,
    marker: string,
    values: Readonly<Record<string, string | null>>,
  ): Promise<Response> {
    const { path, form } = readSentForm(html, marker);
    for (const [name, value] of Object.entries(values)) {
      if (value === null) {
        form.delete(name);
      } else {
        form.set(name, value);
      }
    }
    return this.send(path, form);
  }

  /** Goes on where an answer leads, as a browser does. */
  async follow(response: Response): Promise<string> {
    const path = response.headers.get('Location');
    if (response.status !== 303 || path === null) {
      throw new Error(`answered with ${String(response.status)}`);
    }
    return this.openScreen(path);
  }

  private async addParts(): Promise<void> {
    const { components, componentGroups } = this.content;
    for (const [groupName, names] of parts) {
      const componentIds: string[] = [];
      for (const name of names) {
        const { target } = await components.create(this.asMember('owner'), { name });
        componentIds.push(target.id);
      }
      if (groupName !== null) {
        const fields = { name: groupName, componentIds };
        await componentGroups.create(this.asMember('owner'), fields);
      }
    }
  }
}
