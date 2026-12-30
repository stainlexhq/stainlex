import type { IStatusContentServices } from '@stainlex/status';

import { MemberRole } from '../enums/member-role.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IComponentScreenView } from '../interfaces/i-component-screen-view.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import type { AdminPageService } from './admin-page.service.js';
import { isRoleEnough } from './route-permission.function.js';

/** Reads what the screens of the components draw from (F50, design appendix §D, screen 6). */
export class ComponentViewService {
  /**
   * @param pages - reads the status page.
   * @param content - reads the components and the groups.
   */
  constructor(
    private readonly pages: AdminPageService,
    private readonly content: IStatusContentServices,
  ) {}

  /**
   * Reads the components as they are now.
   *
   * @param member - who looks.
   * @returns the view.
   * @throws {RequestRefusedException} 404 before there is a status page.
   */
  async readView(member: ISignedInMember): Promise<IComponentScreenView> {
    const page = await this.pages.requirePage();
    const { components, componentGroups } = this.content;
    const [allComponents, groups, claims] = await Promise.all([
      components.listWithArchived(page.id),
      componentGroups.list(page.id),
      components.listIncidentClaims(page.id),
    ]);
    return {
      page,
      member,
      isEditor: isRoleEnough(member.role, MemberRole.editor),
      components: allComponents.filter(({ archivedAt }) => archivedAt === null),
      archivedComponents: allComponents.filter(({ archivedAt }) => archivedAt !== null),
      groups,
      claims,
    };
  }

  /**
   * Finds the component or the group an address or a form names.
   *
   * @param things - the components, or the groups.
   * @param id - the id, as the caller wrote it.
   * @returns the one with that id.
   * @throws {RequestRefusedException} 404 when there is none.
   */
  requireListed<TThing extends { readonly id: string }>(
    things: readonly TThing[],
    id: string | undefined,
  ): TThing {
    const thing = things.find((candidate) => candidate.id === id);
    if (thing === undefined) {
      throw new RequestRefusedException(404);
    }
    return thing;
  }
}
