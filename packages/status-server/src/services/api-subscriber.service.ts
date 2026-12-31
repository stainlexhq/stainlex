import {
  ChangeTargetKind,
  retentionRules,
  SubscriberChannel,
  TargetMissingException,
} from '@stainlex/status';

import { apiSubscriberWords as refusals } from '../constants/api-subscriber-words.constant.js';
import {
  subscriberListChoices as choices,
  subscriberStates,
} from '../constants/subscriber-list-choices.constant.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { SubscriberSortField } from '../enums/subscriber-sort-field.enum.js';
import type { IApiCall, IApiCallLine } from '../interfaces/i-api-call.js';
import type { IApiSubscriber, IApiSubscriberCount } from '../interfaces/i-api-subscriber.js';
import type { IApiSubscriberParts } from '../interfaces/i-api-subscriber-parts.js';
import type { IListedSubscriber, ISubscriberFilter } from '../interfaces/i-listed-subscriber.js';
import { readApiIds, readApiObject, readApiText } from './api-body.function.js';
import { createApiRefusal, createDeletedSinceRefusal } from './api-refusal.function.js';
import { toApiTime } from './api-time.function.js';
import { toSubscriberAddress } from './subscriber-address.function.js';

/** @returns one of the words a parameter may be; `undefined` when it was not sent. */
function readChoice<TChoice extends string>(
  query: URLSearchParams,
  name: string,
  words: readonly TChoice[],
): TChoice | undefined {
  const text = query.get(name) ?? '';
  const choice = words.find((candidate) => candidate === text);
  if (choice === undefined && text !== '') {
    throw createApiRefusal(400, refusals.wrongChoice(name, words));
  }
  return choice;
}

/** @returns which subscribers a call asks for: the active ones when it does not say, as at Statuspage. */
function readFilter(query: URLSearchParams): ISubscriberFilter {
  const state = readChoice(query, 'state', choices.state) ?? subscriberStates.active;
  return {
    channel: readChoice(query, 'type', choices.type),
    state: state === subscriberStates.all ? undefined : state,
  };
}

/**
 * The calls for subscribers (F50, SP-173, appendix §D), in the shapes of the [REST API
 * reference](https://developer.statuspage.io/) (version 1.0.0, retrieved 2026-12-30). They show and change personal data, so
 * each takes a key with the scope `admin`.
 */
export class ApiSubscriberService {
  /** @param parts - what the calls work with. */
  constructor(private readonly parts: IApiSubscriberParts) {}

  /** @returns the calls, for the frame. */
  listCalls(): readonly IApiCallLine[] {
    const { admin: scope } = RouteScope;
    const all = { path: '/subscribers', resource: ChangeTargetKind.subscriber, scope } as const;
    const one = { ...all, path: '/subscribers/<id>' } as const;
    return [
      { method: 'GET', ...all, answer: (call) => this.list(call) },
      { method: 'POST', ...all, answer: (call) => this.create(call) },
      { method: 'GET', ...all, path: '/subscribers/count', answer: (call) => this.count(call) },
      { method: 'GET', ...one, answer: (call) => this.get(call) },
      { method: 'PATCH', ...one, answer: (call) => this.change(call) },
      { method: 'DELETE', ...one, answer: (call) => this.delete(call) },
    ];
  }

  private async list({ pageId, query }: IApiCall): Promise<Response> {
    const after = query.get('after');
    if (after !== null) {
      const filter = { ...readFilter(query), text: query.get('q') ?? '' };
      const { count } = this.parts.ranges.readRange(query, 'limit', 0);
      const next = await this.parts.lists.listAfter(pageId, filter, after, count);
      return Response.json(next.map(toApiSubscriber));
    }
    const field = readChoice(query, 'sort_field', choices.sortField) ?? SubscriberSortField.address;
    const { subscribers } = await this.parts.lists.list(pageId, {
      ...{ ...readFilter(query), ...this.parts.ranges.readRange(query, 'limit', 0) },
      text: query.get('q') ?? '',
      sort: {
        field: field === 'relevance' ? SubscriberSortField.address : field,
        isDescending: readChoice(query, 'sort_direction', choices.sortDirection) === 'desc',
      },
    });
    return Response.json(subscribers.map(toApiSubscriber));
  }

  private async count({ pageId, query }: IApiCall): Promise<Response> {
    const { channel, state } = readFilter(query);
    const counts = await this.parts.lists.countAll(pageId);
    const sumOf = (wanted: SubscriberChannel): number =>
      counts
        .filter((one) => one.channel === wanted && (channel ?? wanted) === wanted)
        .filter((one) => (state ?? one.state) === one.state)
        .reduce((sum, { count }) => sum + count, 0);
    const answer: IApiSubscriberCount = {
      email: sumOf(SubscriberChannel.email),
      sms: sumOf(SubscriberChannel.sms),
      webhook: sumOf(SubscriberChannel.webhook),
      integration_partner: 0,
      slack: sumOf(SubscriberChannel.slack),
      teams: sumOf(SubscriberChannel.teams),
    };
    return Response.json(answer);
  }

  private async get({ pageId, parameters }: IApiCall): Promise<Response> {
    return Response.json(
      toApiSubscriber(await this.requireSubscriber(pageId, parameters.get('id'))),
    );
  }

  /**
   * Adds an email subscriber, who is asked to confirm it. `skip_confirmation_notification`, by which Statuspage signs somebody up
   * without their yes, is taken and changes nothing.
   */
  private async create({ pageId, body, request }: IApiCall): Promise<Response> {
    const part = readApiObject(body, 'subscriber');
    const typed = readApiText(part, 'email') ?? null;
    if (typed === null || part.endpoint !== undefined) {
      throw createApiRefusal(422, refusals.onlyEmail);
    }
    const address = toSubscriberAddress(typed);
    if (address === null) throw createApiRefusal(422, refusals.notAnAddress);
    const componentIds = await this.readComponentIds(pageId, part);
    const id = await this.parts.invites.invite(request, {
      ...{ address, isWholePage: componentIds === null, componentIds: componentIds ?? [] },
    });
    const [made] = (await this.parts.lists.list(pageId, { id, offset: 0, count: 1 })).subscribers;
    if (made === undefined) throw createDeletedSinceRefusal('subscriber');
    return Response.json(toApiSubscriber(made), { status: 201 });
  }

  /** Changes what somebody hears of: without `component_ids`, everything on the page, as the reference says. */
  private async change({ pageId, parameters, body, request }: IApiCall): Promise<Response> {
    const { id } = await this.requireSubscriber(pageId, parameters.get('id'));
    await this.parts.changes.changeScope(request, id, await this.readComponentIds(pageId, body));
    return Response.json(toApiSubscriber(await this.requireSubscriber(pageId, id)));
  }

  /** Deletes somebody, and answers with them as they were. */
  private async delete({ pageId, parameters, request }: IApiCall): Promise<Response> {
    const subscriber = await this.requireSubscriber(pageId, parameters.get('id'));
    await this.parts.changes.delete(request, subscriber.id);
    return Response.json(toApiSubscriber(subscriber));
  }

  private async requireSubscriber(
    pageId: string,
    id: string | undefined,
  ): Promise<IListedSubscriber> {
    const query = { id: id ?? '-', offset: 0, count: 1 };
    const [subscriber] = (await this.parts.lists.list(pageId, query)).subscribers;
    if (subscriber === undefined) throw new TargetMissingException(ChangeTargetKind.subscriber);
    return subscriber;
  }

  /** @returns the components of the page that a call names; `null` when it names none, which means everything. */
  private async readComponentIds(
    pageId: string,
    part: IApiCall['body'],
  ): Promise<readonly string[] | null> {
    const ids = readApiIds(part, 'component_ids');
    if (ids === undefined) return null;
    if (ids.length === 0) throw createApiRefusal(422, refusals.noComponents);
    const onPage = new Set((await this.parts.content.components.list(pageId)).map((one) => one.id));
    if (!ids.every((id) => onPage.has(id))) {
      throw createApiRefusal(422, refusals.unknownComponents);
    }
    return [...new Set(ids)];
  }
}

/** @returns a subscriber in the shape of the API. */
function toApiSubscriber(subscriber: IListedSubscriber): IApiSubscriber {
  const { address, channel, componentIds, createdAt, id, isWholePage, quarantinedAt, state } =
    subscriber;
  const addressFor = (wanted: SubscriberChannel): string | null =>
    channel === wanted ? address : null;
  const phoneNumber = addressFor(SubscriberChannel.sms);
  const purgeAt =
    quarantinedAt === null ? null : quarantinedAt + retentionRules.quarantinedSubscriber.keptMs;
  return {
    ...{ id, skip_confirmation_notification: false, mode: channel },
    email: addressFor(SubscriberChannel.email),
    endpoint: addressFor(SubscriberChannel.webhook),
    ...{ phone_number: phoneNumber, phone_country: null, display_phone_number: phoneNumber },
    ...{ obfuscated_channel_name: null, workspace_name: null },
    quarantined_at: quarantinedAt === null ? null : toApiTime(quarantinedAt),
    purge_at: purgeAt === null ? null : toApiTime(purgeAt),
    ...{ components: componentIds, whole_page: isWholePage, page_access_user_id: null },
    ...{ created_at: toApiTime(createdAt), state },
  };
}
