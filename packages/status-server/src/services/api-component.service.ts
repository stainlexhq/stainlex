import {
  ChangeTargetKind,
  ComponentStatus,
  componentStatusesFromWorst,
  type IComponent,
  type IComponentFields,
  type IComponentGroup,
  type IStatusContentServices,
} from '@stainlex/status';

import { componentTextLimits } from '../constants/component-text-limits.constant.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IApiCall, IApiCallLine } from '../interfaces/i-api-call.js';
import type { IApiComponent } from '../interfaces/i-api-component.js';
import { readApiChoice, readApiObject, readApiSwitch, readApiText } from './api-body.function.js';
import type { ApiListService } from './api-list.service.js';
import { createDeletedSinceRefusal } from './api-refusal.function.js';
import { toApiTime } from './api-time.function.js';

/**
 * The calls for components (F50, SP-173, appendix §D), in the shapes of the [REST API
 * reference](https://developer.statuspage.io/) (version 1.0.0, retrieved 2026-12-29).
 */
export class ApiComponentService {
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
    const all = { path: '/components', resource: ChangeTargetKind.component };
    const one = { ...all, path: '/components/<id>' };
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

  /** Lists the components and the groups, which the key `group` tells apart, each group before its own components. */
  private async list({ pageId, query }: IApiCall): Promise<Response> {
    return this.lists.answerPage(await this.readAll(pageId), query);
  }

  private async get({ pageId, parameters }: IApiCall): Promise<Response> {
    const all = await this.readAll(pageId);
    const component = all.find(({ id }) => id === parameters.get('id'));
    if (component === undefined) {
      throw new RequestRefusedException(404);
    }
    return Response.json(component);
  }

  private async create({ pageId, body, request }: IApiCall): Promise<Response> {
    const fields = this.readFields(body);
    const { target } = await this.content.components.create(request, {
      ...fields,
      name: fields.name ?? '',
    });
    return Response.json(await this.readWritten(pageId, target.id), { status: 201 });
  }

  private async change({ pageId, parameters, body, request }: IApiCall): Promise<Response> {
    const id = parameters.get('id') ?? '';
    await this.content.components.change(request, id, this.readFields(body));
    return Response.json(await this.readWritten(pageId, id));
  }

  /** Archives the component, because incidents and uptime name it; for the API it is gone. */
  private async delete({ parameters, request }: IApiCall): Promise<Response> {
    await this.content.components.archive(request, parameters.get('id') ?? '');
    return new Response(null, { status: 204 });
  }

  /**
   * Reads what a call sets. `group_id` may be the word "null", which takes a component out of its group as the reference
   * says; that `null` itself and an empty text do the same is UNCONFIRMED.
   */
  private readFields(body: IApiCall['body']): Partial<IComponentFields> {
    const part = readApiObject(body, 'component');
    const name = readApiText(part, 'name', componentTextLimits.name);
    const groupId = readApiText(part, 'group_id');
    return {
      name: name === null ? '' : name,
      description: readApiText(part, 'description', componentTextLimits.description),
      groupId: groupId === 'null' ? null : groupId,
      ownStatus: readApiChoice(part, 'status', Object.values(ComponentStatus)),
      startDate: readApiText(part, 'start_date'),
      isUptimeShown: readApiSwitch(part, 'showcase'),
      isShownOnlyWhenDegraded: readApiSwitch(part, 'only_show_if_degraded'),
    };
  }

  /** @returns a component that was written, by this call or by an earlier one with the same `Idempotency-Key`. */
  private async readWritten(pageId: string, id: string): Promise<IApiComponent> {
    const components = await this.content.components.list(pageId);
    const component = components.find((candidate) => candidate.id === id);
    if (component === undefined) {
      throw createDeletedSinceRefusal('component');
    }
    return this.mapComponent(component, pageId);
  }

  /** @returns the components and the groups in the page's order. */
  private async readAll(pageId: string): Promise<IApiComponent[]> {
    const [components, groups] = await Promise.all([
      this.content.components.list(pageId),
      this.content.componentGroups.list(pageId),
    ]);
    const componentsByGroup = Map.groupBy(components, ({ groupId }) => groupId);
    const alone = componentsByGroup.get(null) ?? [];
    const sections = [
      ...alone.map((component) => [this.mapComponent(component, pageId)]),
      ...groups.map((group) => {
        const members = componentsByGroup.get(group.id) ?? [];
        return [
          this.mapGroup(group, members, pageId),
          ...members.map((component) => this.mapComponent(component, pageId)),
        ];
      }),
    ];
    return sections.sort(([a], [b]) => (a?.position ?? 0) - (b?.position ?? 0)).flat();
  }

  private mapComponent(component: IComponent, pageId: string): IApiComponent {
    return {
      id: component.id,
      page_id: pageId,
      group_id: component.groupId,
      created_at: toApiTime(component.createdAt),
      updated_at: toApiTime(component.updatedAt),
      group: false,
      name: component.name,
      description: component.description,
      position: component.position,
      status: component.shownStatus,
      showcase: component.isUptimeShown,
      only_show_if_degraded: component.isShownOnlyWhenDegraded,
      automation_email: null,
      start_date: component.startDate,
    };
  }

  /** @returns a group as a component. UNCONFIRMED: that its status is the worst of its components'. */
  private mapGroup(
    group: IComponentGroup,
    members: readonly IComponent[],
    pageId: string,
  ): IApiComponent {
    const worstStatus = componentStatusesFromWorst.find((status) =>
      members.some(({ shownStatus }) => shownStatus === status),
    );
    return {
      id: group.id,
      page_id: pageId,
      group_id: null,
      created_at: toApiTime(group.createdAt),
      updated_at: toApiTime(group.updatedAt),
      group: true,
      name: group.name,
      description: group.description,
      position: group.position,
      status: worstStatus ?? ComponentStatus.operational,
      showcase: false,
      only_show_if_degraded: false,
      automation_email: null,
      start_date: null,
    };
  }
}
