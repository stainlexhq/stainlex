import {
  buildUsualMessage,
  ChangeTargetKind,
  type IChangeRecord,
  type IDowntimeOpening,
  type IEventQuery,
  type IIncidentOpening,
  type LocalTimeService,
} from '@stainlex/status';

import { apiIncidentLists, apiPublicStates } from '../constants/api-incident-states.constant.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IApiCall, IApiCallLine } from '../interfaces/i-api-call.js';
import type { IApiIncident, IApiIncidentPreview } from '../interfaces/i-api-incident.js';
import type { IApiIncidentTools } from '../interfaces/i-api-incident-tools.js';
import type { IJsonObject } from '../interfaces/i-json-value.js';
import { readApiObject } from './api-body.function.js';
import {
  isApiDowntime,
  readDowntimeChange,
  readDowntimeOpening,
  readIncidentChange,
  readIncidentOpening,
} from './api-event-body.function.js';
import { toApiStatus } from './api-event-mapper.service.js';
import { readBackfillDate } from './api-moment.function.js';
import { createApiRefusal } from './api-refusal.function.js';
import { listChosenNames } from './downtime-values.function.js';
import { describeDraft, renderPreview } from './incident-preview.function.js';

/**
 * The calls for incidents and planned downtime, which are one resource at Statuspage (F50, SP-173, appendix §D), in the
 * shapes of the [REST API reference](https://developer.statuspage.io/) (version 1.0.0, retrieved 2026-12-29).
 *
 * @remarks
 * What may follow what is for `IncidentService` and `DowntimeService` to say. Three things differ from Statuspage: a state
 * that is sent without a text gets a fixed sentence, and new downtime the usual message of the screen, because readers never see an empty update; a past incident may name components, which then count in uptime; and **no mail is sent yet**,
 * so `deliver_notifications` is only stored with the update, for the release that sends some. The keys that are taken and
 * not kept, such as those for tweets, are in `IApiIncident`.
 */
export class ApiIncidentService {
  /**
   * @param tools - what the calls for incidents work with.
   * @param localTimes - knows when a day begins on the page.
   */
  constructor(
    private readonly tools: IApiIncidentTools,
    private readonly localTimes: LocalTimeService,
  ) {}

  /** @returns the calls, for the frame. */
  listCalls(): readonly IApiCallLine[] {
    const all = { path: '/incidents', resource: ChangeTargetKind.incident };
    const one = { ...all, path: '/incidents/<id>' };
    const preview = { ...all, path: '/incidents/preview' };
    const { read, write } = RouteScope;
    return [
      { method: 'GET', ...all, scope: read, answer: (call) => this.search(call) },
      { method: 'POST', ...all, scope: write, answer: (call) => this.create(call) },
      ...this.listStateCalls(),
      { method: 'POST', ...preview, scope: read, answer: (call) => this.preview(call) },
      { method: 'GET', ...one, scope: read, answer: (call) => this.get(call) },
      { method: 'PATCH', ...one, scope: write, answer: (call) => this.change(call) },
      { method: 'PUT', ...one, scope: write, answer: (call) => this.change(call) },
      { method: 'DELETE', ...one, scope: write, answer: (call) => this.delete(call) },
    ];
  }

  /** @returns the calls for the lists of one state or a few. */
  private listStateCalls(): readonly IApiCallLine[] {
    return Object.entries(apiIncidentLists).map(([path, states]) => ({
      ...{ method: 'GET', path, scope: RouteScope.read, resource: ChangeTargetKind.incident },
      answer: ({ pageId, query }): Promise<Response> => {
        const { offset, count: limit } = this.tools.lists.readRange(query);
        return this.answerList(pageId, { states, offset, limit });
      },
    }));
  }

  /** Lists incidents and downtime together, those with the text `q` if there is one. The size of a page is `limit` here. */
  private search({ pageId, query }: IApiCall): Promise<Response> {
    const { offset, count: limit } = this.tools.lists.readRange(query, 'limit');
    const text = query.get('q')?.trim() ?? '';
    return this.answerList(pageId, { states: apiPublicStates, text, offset, limit });
  }

  /** Answers with a list, the newest start first. UNCONFIRMED: the order at Statuspage; ours is that of the public files. */
  private async answerList(pageId: string, query: IEventQuery): Promise<Response> {
    const { content, mapper } = this.tools;
    const events = await content.events.list(pageId, query);
    return Response.json(await mapper.mapEvents(pageId, events));
  }

  private async get({ pageId, parameters }: IApiCall): Promise<Response> {
    const { mapper, reader } = this.tools;
    const event = await reader.requirePublic(pageId, parameters.get('id') ?? '');
    return Response.json(await mapper.mapEvent(pageId, event));
  }

  private async create({ pageId, body, request }: IApiCall): Promise<Response> {
    const { content, reader } = this.tools;
    const part = readApiObject(body, 'incident');
    const { target } = isApiDowntime(part)
      ? await content.downtimes.open(request, await this.readPlan(pageId, part))
      : await content.incidents.open(request, await this.readOpening(part));
    return Response.json(await reader.readWritten(pageId, target.id), { status: 201 });
  }

  /** Changes what is sent, in one write: a name, a state and a text come on the page together or not at all. */
  private async change({ pageId, parameters, body, request }: IApiCall): Promise<Response> {
    const { content, reader } = this.tools;
    const event = await reader.requirePublic(pageId, parameters.get('id') ?? '');
    const part = readApiObject(body, 'incident');
    await ('steps' in event
      ? content.downtimes.change(request, event.id, readDowntimeChange(part, event))
      : content.incidents.change(request, event.id, readIncidentChange(part)));
    return Response.json(await reader.readWritten(pageId, event.id));
  }

  /** Deletes one and answers with what it was. */
  private async delete({ pageId, parameters, request }: IApiCall): Promise<Response> {
    const { content, mapper, reader } = this.tools;
    const id = parameters.get('id') ?? '';
    if ((await content.events.read(pageId, id)) === null) {
      // Either there was none, or this call was sent before: then the change log knows what it was.
      return Response.json(this.mapDeleted(await content.incidents.delete(request, id)));
    }
    const event = await reader.requirePublic(pageId, id);
    const answer = await mapper.mapEvent(pageId, event);
    await ('steps' in event ? content.downtimes : content.incidents).delete(request, id);
    return Response.json(answer);
  }

  /** Works out what creating an incident would make, and draws it as the admin does. It writes nothing. */
  private async preview({ pageId, body, request }: IApiCall): Promise<Response> {
    const { content, mapper, pages, clock } = this.tools;
    const part = readApiObject(body, 'incident');
    if (isApiDowntime(part)) {
      throw createApiRefusal(422, 'Only an incident can be previewed, and not planned downtime.');
    }
    const nowMs = clock.now().getTime();
    const opening = await this.readOpening(part);
    const incident = await content.incidents.preview(request, opening, nowMs);
    const [page, components, answer] = await Promise.all([
      pages.requirePage(),
      content.components.listWithArchived(pageId),
      mapper.mapEvent(pageId, incident),
    ]);
    const drawing = describeDraft({ page, components, nowMs }, incident, incident.state);
    const preview: IApiIncidentPreview = {
      ...answer,
      ...{ id: null, shortlink: null, html: renderPreview(drawing).toString() },
      incident_updates: answer.incident_updates.map((update) => ({
        ...update,
        ...{ id: null, incident_id: null },
      })),
    };
    return Response.json(preview);
  }

  /** Reads a new downtime. Without a text it gets the usual message, as on the screen. */
  private async readPlan(pageId: string, part: IJsonObject): Promise<IDowntimeOpening> {
    const opening = readDowntimeOpening(part);
    if ((opening.message ?? '').trim() !== '') {
      return opening;
    }
    const components = await this.tools.content.components.listWithArchived(pageId);
    const parts = (opening.componentIds ?? []).join(' ');
    return { ...opening, message: buildUsualMessage(listChosenNames(components, { parts })) };
  }

  private async readOpening(part: IJsonObject): Promise<IIncidentOpening> {
    const { timeZone } = await this.tools.pages.requirePage();
    return readIncidentOpening(part, readBackfillDate(part, timeZone, this.localTimes));
  }

  /** @returns what the change log has kept of one that an earlier call with the same `Idempotency-Key` deleted. */
  private mapDeleted({ pageId, target, replacedTexts }: IChangeRecord): Partial<IApiIncident> {
    const texts = new Map(replacedTexts.map(({ name, text }) => [name, text]));
    const state = apiPublicStates.find((candidate) => String(candidate) === texts.get('state'));
    if (state === undefined) {
      throw new RequestRefusedException(404);
    }
    const name = texts.get('name') ?? '';
    return { id: target.id, page_id: pageId, name, status: toApiStatus(state) };
  }
}
