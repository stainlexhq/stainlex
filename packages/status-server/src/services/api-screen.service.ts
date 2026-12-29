import { apiScreenWords as words } from '../constants/api-screen-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IApiScreenContents } from '../interfaces/i-api-screen-contents.js';
import type { IOpenApiDocument } from '../interfaces/i-open-api-document.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { IScreenRoute } from '../interfaces/i-route.js';
import type { AdminPageService } from './admin-page.service.js';
import { safeHtml } from './safe-html.function.js';

const path = '/api';

/**
 * The screen "API" (F50, D264): how to call the API of this very page, for everybody who is signed in. One call has the
 * address `/api?call=<name>`, and a search `/api?q=<text>`, so both can be sent to somebody.
 *
 * @remarks
 * It alone lets the page's script call our own host. The session opens nothing there: a call of the API needs a key, and the
 * script sends no cookie.
 */
export class ApiScreenService {
  /** The document as people download it. */
  private readonly file: string;

  /**
   * @param document - the document of the API.
   * @param pages - reads the status page, and answers with a screen.
   * @param contents - draws what is on the screen.
   */
  constructor(
    document: IOpenApiDocument,
    private readonly pages: AdminPageService,
    private readonly contents: IApiScreenContents,
  ) {
    this.file = `${JSON.stringify(document, null, 2)}\n`;
  }

  /** @returns the lines for the route table. */
  buildRoutes(): readonly IScreenRoute[] {
    const access = {
      role: MemberRole.reader,
      limit: RouteLimit.read,
      scope: RouteScope.session,
    } as const;
    return [
      {
        method: 'GET',
        path,
        ...access,
        isCallingOwnHost: true,
        handle: (request, context) => this.show(request, context),
      },
      {
        method: 'GET',
        path: `${path}/openapi.json`,
        ...access,
        handle: (): Response =>
          new Response(this.file, {
            headers: {
              'Content-Type': 'application/json',
              'Content-Disposition': 'attachment; filename="openapi.json"',
            },
          }),
      },
    ];
  }

  private async show(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const query = new URL(request.url).searchParams;
    const page = await this.pages.requirePage();
    const { overview, calls } = this.contents;
    const name = query.get('call');
    if (name !== null) {
      const call = calls.find(name);
      if (call === undefined) {
        throw new RequestRefusedException(404);
      }
      return this.pages.toResponse(page, {
        ...{ title: call.operation.summary, menuPath: path, member, actions: null },
        back: { path, label: words.title },
        note: calls.renderNote(call),
        content: calls.render(call, page.id),
      });
    }
    return this.pages.toResponse(page, {
      ...{ title: words.title, menuPath: path, member },
      note: safeHtml`<p class="muted">${words.note}</p>`,
      actions: safeHtml`<a class="button button-secondary" href="${path}/openapi.json" download="openapi.json">${words.download}</a>`,
      content: overview.render(member, page.id, query.get('q')?.trim() ?? ''),
    });
  }
}
