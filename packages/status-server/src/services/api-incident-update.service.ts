import {
  ChangeRefusal,
  ChangeRefusedException,
  ChangeTargetKind,
  type IDowntimeChange,
  type IIncidentUpdateEdit,
  IncidentState,
} from '@stainlex/status';

import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IApiCall, IApiCallLine } from '../interfaces/i-api-call.js';
import type { IApiIncidentTools } from '../interfaces/i-api-incident-tools.js';
import type { IJsonObject } from '../interfaces/i-json-value.js';
import { readApiObject, readApiSwitch, readApiText } from './api-body.function.js';
import { readApiUpdate, readOptionalIncident } from './api-event-body.function.js';
import { readApiMoment } from './api-moment.function.js';
import { createApiRefusal } from './api-refusal.function.js';

/**
 * The calls that correct an update and take a postmortem back, as in the [REST API reference](https://developer.statuspage.io/) (version 1.0.0,
 * retrieved 2026-12-29), and two that Statuspage lacks: cancelling a downtime and giving it another end (F50, SP-173,
 * appendix §D).
 */
export class ApiIncidentUpdateService {
  /** @param tools - what the calls for incidents work with. */
  constructor(private readonly tools: IApiIncidentTools) {}

  /** @returns the calls, for the frame. */
  listCalls(): readonly IApiCallLine[] {
    const write = { scope: RouteScope.write, resource: ChangeTargetKind.incident } as const;
    const update = { ...write, path: '/incidents/<id>/incident_updates/<updateId>' };
    const cancel = { ...write, path: '/incidents/<id>/cancel' };
    const extend = { ...write, path: '/incidents/<id>/extend' };
    const postmortem = { ...write, path: '/incidents/<id>/postmortem' };
    return [
      { method: 'PATCH', ...update, answer: (call) => this.edit(call) },
      { method: 'PUT', ...update, answer: (call) => this.edit(call) },
      { method: 'POST', ...cancel, answer: (call) => this.cancel(call) },
      { method: 'POST', ...extend, answer: (call) => this.extend(call) },
      { method: 'DELETE', ...postmortem, answer: (call) => this.withdrawPostmortem(call) },
    ];
  }

  /** Corrects the text or the time of an update, or whether people are to be told of it, and answers with the update. */
  private async edit({ pageId, parameters, body, request }: IApiCall): Promise<Response> {
    const { content, reader } = this.tools;
    const updateId = parameters.get('updateId') ?? '';
    const event = await reader.requirePublic(pageId, parameters.get('id') ?? '');
    if (!event.updates.some(({ id, isPublic }) => isPublic && id === updateId)) {
      throw new RequestRefusedException(404);
    }
    const edit = readEdit(readApiObject(body, 'incident_update'));
    const service = 'steps' in event ? content.downtimes : content.incidents;
    const record = await service.editUpdate(request, event.id, updateId, edit);
    const { incident_updates: updates } = await reader.readWritten(pageId, record);
    return Response.json(updates.find(({ id }) => id === updateId));
  }

  /** Cancels a downtime. It is then `completed`, as in the public files, and its last update says that it was cancelled. */
  private cancel(call: IApiCall): Promise<Response> {
    const { message, isTellingWanted } = readApiUpdate(readOptionalIncident(call.body));
    return this.changeDowntime(call, { state: IncidentState.cancelled, message, isTellingWanted });
  }

  /** Gives a downtime another end; the steps of the end move with it. A text with it becomes an update. */
  private extend(call: IApiCall): Promise<Response> {
    const part = readApiObject(call.body, 'incident');
    const scheduledUntil = readApiMoment(part, 'scheduled_until');
    if (scheduledUntil === undefined) {
      throw createApiRefusal(422, 'Nothing was saved, because `scheduled_until` is missing.');
    }
    const { message, isTellingWanted } = readApiUpdate(part);
    return this.changeDowntime(call, { scheduledUntil, message, isTellingWanted });
  }

  /** Takes a postmortem back. What is gone has no body, as at Statuspage; an incident without one answers 404, as there. */
  private async withdrawPostmortem({ parameters, request }: IApiCall): Promise<Response> {
    try {
      await this.tools.content.postmortems.withdraw(request, parameters.get('id') ?? '');
    } catch (error) {
      const isMissing =
        error instanceof ChangeRefusedException &&
        error.refusal === ChangeRefusal.postmortemMissing;
      throw isMissing ? createApiRefusal(404, error.message) : error;
    }
    return new Response(null, { status: 204 });
  }

  private async changeDowntime(
    { pageId, parameters, request }: IApiCall,
    change: IDowntimeChange,
  ): Promise<Response> {
    const { content, reader } = this.tools;
    const event = await reader.requirePublic(pageId, parameters.get('id') ?? '');
    if (!('steps' in event)) {
      throw createApiRefusal(
        422,
        'Nothing was saved, because this is an incident, and only planned downtime can be cancelled or extended.',
      );
    }
    const record = await content.downtimes.change(request, event.id, change);
    return Response.json(await reader.readWritten(pageId, record));
  }
}

/** @returns what a call corrects; an empty text is one, which the page refuses. */
function readEdit(part: IJsonObject): Partial<IIncidentUpdateEdit> {
  const message = readApiText(part, 'body');
  return {
    message: message === null ? '' : message,
    displayAt: readApiMoment(part, 'display_at'),
    isTellingWanted: readApiSwitch(part, 'deliver_notifications'),
  };
}
