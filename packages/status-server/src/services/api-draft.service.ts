import { ChangeTargetKind, type IIncident, IncidentState } from '@stainlex/status';

import { apiPublicStates } from '../constants/api-incident-states.constant.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IApiCall, IApiCallLine } from '../interfaces/i-api-call.js';
import type { IApiIncidentTools } from '../interfaces/i-api-incident-tools.js';
import {
  findUsualMessage,
  readIncidentChange,
  readOptionalIncident,
} from './api-event-body.function.js';
import { createApiRefusal } from './api-refusal.function.js';

/**
 * The calls for drafts, which Statuspage does not have (F50, SP-173, appendix §D): what the checks found and a person, or a
 * script, publishes or dismisses. A draft has the shape of an incident, with the updates that only the team sees.
 *
 * @remarks
 * A key may do what the table of moves allows the API, and no more: it can publish a dismissed draft after all, but neither
 * make a draft nor publish one that was withdrawn.
 */
export class ApiDraftService {
  /** @param tools - what the calls for incidents work with. */
  constructor(private readonly tools: IApiIncidentTools) {}

  /** @returns the calls, for the frame. */
  listCalls(): readonly IApiCallLine[] {
    const all = { path: '/drafts', resource: ChangeTargetKind.incident };
    const publish = { ...all, path: '/drafts/<id>/publish' };
    const dismiss = { ...all, path: '/drafts/<id>/dismiss' };
    const { read, write } = RouteScope;
    return [
      { method: 'GET', ...all, scope: read, answer: (call) => this.list(call) },
      { method: 'POST', ...publish, scope: write, answer: (call) => this.publish(call) },
      { method: 'POST', ...dismiss, scope: write, answer: (call) => this.dismiss(call) },
    ];
  }

  /** Lists the drafts that wait for a decision, the newest start first. */
  private async list({ pageId, query }: IApiCall): Promise<Response> {
    const { content, lists, mapper } = this.tools;
    const { offset, count: limit } = lists.readRange(query);
    const states = [IncidentState.draft];
    const drafts = await content.events.list(pageId, { states, offset, limit });
    return Response.json(await mapper.mapEvents(pageId, drafts));
  }

  /**
   * Publishes a draft, as `investigating` and with its own text unless the call says otherwise: it takes what a change of an
   * incident takes.
   */
  private async publish({ pageId, parameters, body, request }: IApiCall): Promise<Response> {
    const { content, pages, reader } = this.tools;
    // Read before the draft, so that what somebody else decides meanwhile is noticed.
    const { revision: seenRevision } = await pages.requirePage();
    const draft = await this.requireIncident(pageId, parameters.get('id') ?? '');
    const isPublished = apiPublicStates.includes(draft.state);
    if (isPublished && !(await this.isRepeat(pageId, draft.id, request.change.id))) {
      throw createApiRefusal(422, 'Nothing was saved, because this draft is published already.');
    }
    const change = readIncidentChange(readOptionalIncident(body));
    const { state = IncidentState.investigating } = change;
    await content.incidents.change({ ...request, seenRevision }, draft.id, {
      ...change,
      ...{ state, usualMessage: findUsualMessage(state) },
    });
    return Response.json(await reader.readWritten(pageId, draft.id));
  }

  /** Keeps a draft off the page. No new one comes for the same failure. */
  private async dismiss({ pageId, parameters, request }: IApiCall): Promise<Response> {
    const { content, reader } = this.tools;
    const { id } = await this.requireIncident(pageId, parameters.get('id') ?? '');
    await content.incidents.update(request, id, { state: IncidentState.dismissed });
    return Response.json(await reader.readWritten(pageId, id));
  }

  private async requireIncident(pageId: string, id: string): Promise<IIncident> {
    const incident = await this.tools.content.incidents.read(pageId, id);
    if (incident === null) {
      throw new RequestRefusedException(404);
    }
    return incident;
  }

  /** @returns whether this very call has published it: then it is answered as the first time. */
  private async isRepeat(pageId: string, id: string, changeId: string): Promise<boolean> {
    const target = { kind: ChangeTargetKind.incident, id };
    const changes = await this.tools.content.changeLog.readChangesSince({ pageId, target }, 0);
    return changes.some((change) => change.id === changeId);
  }
}
