import {
  ChangeTargetKind,
  type IChangeRecord,
  type IComponentGroupFields,
  type IStatusContentServices,
} from '@stainlex/status';

import { componentTextLimits } from '../constants/component-text-limits.constant.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IApiCall, IApiCallLine } from '../interfaces/i-api-call.js';
import type { IApiComponentGroup } from '../interfaces/i-api-component.js';
import { readApiIds, readApiObject, readApiText } from './api-body.function.js';
import type { ApiListService } from './api-list.service.js';
import { createApiRefusal, createDeletedSinceRefusal } from './api-refusal.function.js';
import { toApiTime } from './api-time.function.js';

/**
 * The calls for groups of components (F50, SP-173, appendix §D), in the shapes of the [REST API
 * reference](https://developer.statuspage.io/) (version 1.0.0, retrieved 2026-12-29).
 *
 * @remarks
 * A group of ours may be empty, and stays when its last component goes. At Statuspage neither is so.
 */
export class ApiComponentGroupService {
  /**
   * @param content - reads and changes the page.
   * @param lists - cuts lists into pages.
   */
  constructor(
    private readonly content: IStatusContentServices,
    private readonly lists: ApiListService,
  ) {}

  /** @returns the calls, for the frame. */
  listCalls(): readonly IApiCallLine[] {
    const all = { path: '/component-groups', resource: ChangeTargetKind.componentGroup };
    const one = { ...all, path: '/component-groups/<id>' };
    const { read, write } = RouteScope;
    return [
      { method: 'GET', ...all, scope: read, answer: (call) => this.list(call) },
      { method: 'POST', ...all, scope: write, answer: (call) => this.create(call) },
      { method: 'GET', ...one, scope: read, answer: (call) => this.get(call) },
      { method: 'PATCH', ...one, scope: write, answer: (call) => this.change(call) },
      { method: 'PUT', ...one, scope: write, answer: (call) => this.change(call) },
      { method: 'DELETE', ...one, scope: write, answer: (call) => this.delete(call) },
    ];
  }

  private async list({ pageId, query }: IApiCall): Promise<Response> {
    return this.lists.answerPage(await this.readAll(pageId), query);
  }

  private async get({ pageId, parameters }: IApiCall): Promise<Response> {
    const group = await this.findGroup(pageId, parameters.get('id'));
    if (group === undefined) {
      throw new RequestRefusedException(404);
    }
    return Response.json(group);
  }

  private async create({ pageId, body, request }: IApiCall): Promise<Response> {
    const fields = this.readFields(body);
    if (fields.componentIds === undefined) {
      throw createApiRefusal(422, 'Nothing was saved, because `components` is missing.');
    }
    const { target } = await this.content.componentGroups.create(request, {
      ...fields,
      name: fields.name ?? '',
    });
    return Response.json(await this.readWritten(pageId, target.id), { status: 201 });
  }

  /** Changes what is sent. The reference asks for both the name and the components; one alone is taken here too. */
  private async change({ pageId, parameters, body, request }: IApiCall): Promise<Response> {
    const id = parameters.get('id') ?? '';
    await this.content.componentGroups.change(request, id, this.readFields(body));
    return Response.json(await this.readWritten(pageId, id));
  }

  /** Deletes a group and answers with what it was. Its components stay on the page without a group. */
  private async delete({ pageId, parameters, request }: IApiCall): Promise<Response> {
    const id = parameters.get('id') ?? '';
    const groups = await this.readAll(pageId);
    const record = await this.content.componentGroups.delete(request, id);
    return Response.json(groups.find((group) => group.id === id) ?? this.mapDeleted(record));
  }

  /** Reads what a call sets. The description stands beside `component_group` and not in it, as the reference has it. */
  private readFields(body: IApiCall['body']): Partial<IComponentGroupFields> {
    const part = readApiObject(body, 'component_group');
    const name = readApiText(part, 'name', componentTextLimits.name);
    return {
      name: name === null ? '' : name,
      description: readApiText(body, 'description', componentTextLimits.description),
      componentIds: readApiIds(part, 'components'),
    };
  }

  private async findGroup(
    pageId: string,
    id: string | undefined,
  ): Promise<IApiComponentGroup | undefined> {
    return (await this.readAll(pageId)).find((group) => group.id === id);
  }

  /** @returns a group that was written, by this call or by an earlier one with the same `Idempotency-Key`. */
  private async readWritten(pageId: string, id: string): Promise<IApiComponentGroup> {
    const group = await this.findGroup(pageId, id);
    if (group === undefined) {
      throw createDeletedSinceRefusal('group');
    }
    return group;
  }

  private async readAll(pageId: string): Promise<IApiComponentGroup[]> {
    const [groups, components] = await Promise.all([
      this.content.componentGroups.list(pageId),
      this.content.components.list(pageId),
    ]);
    const componentsByGroup = Map.groupBy(components, ({ groupId }) => groupId);
    return groups.map((group) => ({
      id: group.id,
      page_id: pageId,
      name: group.name,
      description: group.description,
      components: (componentsByGroup.get(group.id) ?? []).map(({ id }) => id),
      position: String(group.position),
      created_at: toApiTime(group.createdAt),
      updated_at: toApiTime(group.updatedAt),
    }));
  }

  /**
   * Maps a group that an earlier call with the same `Idempotency-Key` deleted.
   *
   * @param record - that deletion.
   * @returns what the change log has kept of the group: all but its place and its times.
   */
  private mapDeleted({
    pageId,
    target,
    replacedTexts,
  }: IChangeRecord): Partial<IApiComponentGroup> {
    const texts = new Map(replacedTexts.map(({ name, text }) => [name, text]));
    const description = texts.get('description') ?? '';
    return {
      id: target.id,
      page_id: pageId,
      name: texts.get('name') ?? '',
      description: description === '' ? null : description,
      components: (texts.get('componentIds') ?? '').split(' ').filter((id) => id !== ''),
    };
  }
}
