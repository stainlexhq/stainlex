import type { ILinkedPage } from '@stainlex/status';

import { MemberRole } from '../enums/member-role.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type {
  ILinkedPageScreenTools,
  ILinkedPageScreenView,
} from '../interfaces/i-linked-page-screen.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import { resolvePersonZone } from './person-zone.function.js';
import { isRoleEnough } from './route-permission.function.js';

/** Reads what the screens of the status hub draw from (F50, hub design H3.4). */
export class LinkedPageViewService {
  /** @param tools - reads the page and the list. */
  constructor(
    private readonly tools: Pick<ILinkedPageScreenTools, 'pages' | 'content' | 'clock'>,
  ) {}

  /**
   * Reads the list as it is now.
   *
   * @param request - the request, which tells the person's zone.
   * @param member - who looks.
   * @returns the view.
   * @throws {RequestRefusedException} 404 before there is a status page.
   */
  async readView(request: Request, member: ISignedInMember): Promise<ILinkedPageScreenView> {
    const { clock, content, pages } = this.tools;
    const page = await pages.requirePage();
    const [lines, reads] = await Promise.all([
      content.linkedPages.list(page.id),
      content.linkedPages.listReads(page.id),
    ]);
    return {
      ...{ page, member, lines },
      isEditor: isRoleEnough(member.role, MemberRole.editor),
      zone: resolvePersonZone(request, page.timeZone),
      nowMs: clock.now().getTime(),
      reads: new Map(reads.map((read) => [read.linkedPageId, read])),
    };
  }

  /**
   * Finds the line that an address or a form names.
   *
   * @param view - the list.
   * @param id - the id, as the caller wrote it.
   * @returns the line.
   * @throws {RequestRefusedException} 404 when there is none.
   */
  requireLine({ lines }: ILinkedPageScreenView, id: string | undefined): ILinkedPage {
    const line = lines.find((candidate) => candidate.id === id);
    if (line === undefined) throw new RequestRefusedException(404);
    return line;
  }
}
