import { ChangeActorKind, ComponentStatus, IncidentState } from '@stainlex/status';

import type { IApiReferenceCall } from '../interfaces/i-api-reference-call.js';
import type { IJsonObject, JsonValue } from '../interfaces/i-json-value.js';
import type { IOpenApiDocument } from '../interfaces/i-open-api-document.js';
import { listReferenceCalls } from '../services/api-reference.function.js';
import { ApiCalls, type ITestAnswer } from './api-calls.spec-support.js';

/** One way to make a documented call. */
export interface IExampleCall extends IApiReferenceCall {
  /** Which example it is. */
  name: string;
  /** What it sends; nothing for a call without a body. */
  body?: IJsonObject;
}

/** @returns every example of every call; a call without a body, or that works without one, is there without one. */
export function listExampleCalls(document: IOpenApiDocument): IExampleCall[] {
  return listReferenceCalls(document).flatMap((call): IExampleCall[] => {
    const { operationId, requestBody } = call.operation;
    const { examples = {} } = requestBody?.content['application/json'] ?? {};
    const withBody = Object.entries(examples).map(([name, { value }]) => ({
      ...{ ...call, name: `${operationId}, ${name}`, body: value as IJsonObject },
    }));
    return requestBody?.required === true
      ? withBody
      : [{ ...call, name: operationId }, ...withBody];
  });
}

/** @returns the names and texts of a form that says what an object says, as `curl` sends them. */
export function toFormFields(value: JsonValue, name = ''): Array<[string, string]> {
  if (Array.isArray(value)) {
    return value.map((entry: JsonValue) => [
      `${name}[]`,
      JSON.stringify(entry).replaceAll('"', ''),
    ]);
  }
  if (typeof value !== 'object' || value === null) {
    return [[name, String(value)]];
  }
  return Object.entries(value).flatMap(([key, part]) =>
    toFormFields(part ?? null, name === '' ? key : `${name}[${key}]`),
  );
}

/** The real API with something under every id that the examples name in capitals. */
export class ApiDocumentCalls {
  private constructor(
    /** The API. */
    readonly api: ApiCalls,
    private readonly key: string,
  ) {}

  /** Opens the API; close it after the test. */
  static async open(): Promise<ApiDocumentCalls> {
    const api = await ApiCalls.open({ isMailOn: true });
    return new ApiDocumentCalls(api, await api.makeKey({ id: 'everything', scope: 'admin' }));
  }

  /** Closes the database and deletes it. */
  close(): Promise<void> {
    return this.api.close();
  }

  /** Makes a call of the document, about things that are made for it. */
  async make(call: IExampleCall, format: 'json' | 'form'): Promise<ITestAnswer<JsonValue>> {
    // Each call has all of the key's calls of a minute.
    this.api.screens.access.clock.advance(60_000);
    const ids = await this.makeThings(call.operation.operationId);
    const fill = (text: string): string =>
      [...ids].reduce((filled, [name, id]) => filled.replaceAll(name, id), text);
    const path = fill(call.path.replace(/\{(\w+)\}/g, (_, name: string) => name.toUpperCase()));
    const body = call.body === undefined ? null : fill(JSON.stringify(call.body));
    const isForm = format === 'form' && body !== null;
    const form = isForm ? new URLSearchParams(toFormFields(JSON.parse(body) as JsonValue)) : null;
    const type = isForm ? 'application/x-www-form-urlencoded' : 'application/json';
    return this.api.send<JsonValue>(path, {
      method: call.method,
      headers: {
        Authorization: `Bearer ${this.key}`,
        ...(body === null ? {} : { 'Content-Type': type }),
      },
      body: form?.toString() ?? body,
    });
  }

  /** Leaves one page on the status hub, whatever the calls before have added. */
  private async makeLinkedPage(): Promise<string> {
    const { screens } = this.api;
    const { linkedPages } = screens.content;
    for (const { id } of await linkedPages.list('page')) {
      await linkedPages.remove(screens.asMember('owner'), id);
    }
    const added = await linkedPages.add(screens.asMember('owner'), [
      { name: 'Vendor', url: 'vendor.example.com' },
    ]);
    return added?.target.id ?? '';
  }

  /** Ends an incident and writes about it afterwards. */
  private async writePostmortem(incidentId: string): Promise<void> {
    const { screens } = this.api;
    const { incidents, postmortems } = screens.content;
    const end = { state: IncidentState.resolved, message: 'It is over.' };
    await incidents.update(screens.asMember('owner'), incidentId, end);
    await postmortems.publish(screens.asMember('owner'), incidentId, 'It was the disk.');
  }

  private async makeThings(operationId: string): Promise<ReadonlyMap<string, string>> {
    const { screens } = this.api;
    const { target } = await screens.content.components.create(screens.asMember('owner'), {
      name: 'Card payments',
    });
    const group = await screens.content.componentGroups.create(screens.asMember('owner'), {
      ...{ name: 'Paying', componentIds: [] },
    });
    const components = [{ id: target.id, status: ComponentStatus.majorOutage }];
    const incident = await screens.content.incidents.open(screens.asMember('owner'), {
      ...{
        state: IncidentState.investigating,
        name: 'Down',
        message: 'We are looking.',
        components,
      },
    });
    if (operationId === 'deletePostmortem') await this.writePostmortem(incident.target.id);
    const downtime = await screens.content.downtimes.open(screens.asMember('owner'), {
      ...{ name: 'Upgrade', message: 'Planned work.', componentIds: [target.id] },
      ...{ scheduledFor: Date.parse('2030-01-13T22:00:00Z') },
      scheduledUntil: Date.parse('2030-01-13T23:00:00Z'),
    });
    const asOwner = screens.asMember('owner');
    const actor = { kind: ChangeActorKind.monitor, id: null };
    const draft = await screens.content.incidents.open(
      { ...asOwner, change: { ...asOwner.change, actor } },
      { state: IncidentState.draft, name: 'Checks fail', message: 'Checks fail.', components },
    );
    const { updates } = (await screens.content.incidents.read('page', incident.target.id)) ?? {
      updates: [],
    };
    // Each call finds one subscriber, and nobody who was asked a minute ago.
    await screens.access.server.store.outsideWrites.write(
      [
        'DELETE FROM subscriber',
        'DELETE FROM suppression',
        'DELETE FROM rateCount',
        `INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, consentJson)
          VALUES ('subscriber01', 'page', 'email', 'grace@example.com', 'hash', 'active', 1, 'token', 1, '{}')`,
      ].map((sql) => ({ sql, values: [] })),
    );
    const isAboutDowntime = operationId.endsWith('Downtime');
    return new Map([
      ['LINKED_PAGE_ID', await this.makeLinkedPage()],
      ['PAGE_ID', 'page'],
      ['COMPONENT_ID', target.id],
      ['GROUP_ID', group.target.id],
      ['INCIDENT_ID', isAboutDowntime ? downtime.target.id : incident.target.id],
      ['UPDATE_ID', updates[0]?.id ?? ''],
      ['DRAFT_ID', draft.target.id],
      ['SUBSCRIBER_ID', 'subscriber01'],
    ]);
  }
}
