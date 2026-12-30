import {
  ChangeTargetKind,
  DryRunPublishTarget,
  type IPublishTarget,
  type ISiteModel,
  resolvePublishHeaders,
} from '@stainlex/status';

import { RouteScope } from '../enums/route-scope.enum.js';
import type { IApiCall, IApiCallLine } from '../interfaces/i-api-call.js';
import type { IApiPreview, IApiPreviewFile } from '../interfaces/i-api-preview.js';
import type { IApiPreviewParts } from '../interfaces/i-api-preview-parts.js';
import { createApiRefusal } from './api-refusal.function.js';

/** The media types whose files are text. */
const textTypePattern = /^text\/|^application\/|^image\/svg/;

/** How many bytes are turned into Base64 characters at once, because a call takes a limited number of arguments. */
const base64ChunkSize = 32_768;

/** What the publisher finds in place of a store: nothing. What it writes stays in the `DryRunPublishTarget` over it. */
const emptyTarget: IPublishTarget = {
  read: () => Promise.resolve(null),
  readBytes: () => Promise.resolve(null),
  list: () => Promise.resolve([]),
  write: () => Promise.reject(new Error('A preview writes nothing to a store.')),
  delete: () => Promise.reject(new Error('A preview deletes nothing from a store.')),
};

/**
 * `GET P/preview` (F50, X-6, appendix §D): every file of the page as it would be published now, for `status preview` and for
 * the commands that need to know the page before they change it. Statuspage has no such call.
 *
 * @remarks
 * It publishes nothing, notes nothing and takes no lease. All it gives may be public, so a `read` key is enough. A large page
 * takes seconds and much memory to draw, so one is drawn at a time, and `files=false` draws none.
 */
export class ApiPreviewService {
  private isDrawing = false;

  /** @param parts - the page, and what draws it. */
  constructor(private readonly parts: IApiPreviewParts) {}

  /** @returns the call, for the frame. */
  listCalls(): readonly IApiCallLine[] {
    return [
      {
        ...{ method: 'GET', path: '/preview', scope: RouteScope.read },
        resource: ChangeTargetKind.page,
        answer: (call) => this.preview(call),
      },
    ];
  }

  private async preview({ pageId, query }: IApiCall): Promise<Response> {
    const { generator, previews, publicUrl, subscriberUrl } = this.parts;
    const wanted = query.get('files') ?? 'true';
    if (wanted !== 'true' && wanted !== 'false') {
      throw createApiRefusal(400, '`files` must be true or false.');
    }
    if (publicUrl === null) {
      throw createApiRefusal(
        422,
        'The page cannot be drawn or published, because status.yml has no publicUrl that can be used. Set it, and start the server again.',
      );
    }
    const drawn =
      wanted === 'true'
        ? await this.drawAlone(publicUrl)
        : {
            model: await previews.readModel(pageId, { publicUrl, subscriberUrl }),
            files: [],
            missing_keys: [],
          };
    const answer: IApiPreview = { page_id: pageId, generator, ...drawn };
    return Response.json(answer);
  }

  /** Draws the page, unless one is being drawn: a script that asks for many would leave no time for the admin. */
  private async drawAlone(
    publicUrl: string,
  ): Promise<Pick<IApiPreview, 'model' | 'files' | 'missing_keys'>> {
    if (this.isDrawing) {
      const retryAfter = new Map([['Retry-After', '3']]);
      throw createApiRefusal(429, 'Another preview is being drawn. Try again.', retryAfter);
    }
    this.isDrawing = true;
    try {
      return await this.draw(publicUrl);
    } finally {
      this.isDrawing = false;
    }
  }

  /** Runs a publishing pass whose files stay in memory. */
  private async draw(
    publicUrl: string,
  ): Promise<Pick<IApiPreview, 'model' | 'files' | 'missing_keys'>> {
    const { clock, generator, publishTarget, statusModule, store, subscriberUrl } = this.parts;
    const target = new DryRunPublishTarget(emptyTarget, clock);
    const { missingKeys } = await statusModule.createStorePublish().publish({
      ...{ store, target, settings: { publicUrl, subscriberUrl, generator }, isDryRun: false },
      source: { address: publicUrl, readBytes: (key) => publishTarget.readBytes(key) },
      ...{ oldStore: null, isEmergencyFile: null, isOlderAllowed: false },
    });
    const { writtenKeys } = await target.listChanges();
    const files = await Promise.all(writtenKeys.map((key) => readFile(target, key)));
    return { model: findModel(files), files, missing_keys: missingKeys };
  }
}

/** Reads a file that was drawn. */
async function readFile(target: IPublishTarget, key: string): Promise<IApiPreviewFile> {
  const bytes = (await target.readBytes(key)) ?? new Uint8Array();
  const { contentType: type } = resolvePublishHeaders(key);
  return textTypePattern.test(type) && !type.endsWith('octet-stream')
    ? { key, content_type: type, encoding: 'utf-8', content: new TextDecoder().decode(bytes) }
    : { key, content_type: type, encoding: 'base64', content: toBase64(bytes) };
}

/** @returns the model among the files of a page; every pass writes one. */
function findModel(files: readonly IApiPreviewFile[]): ISiteModel {
  const site = files.find(({ key }) => key.startsWith('site/'));
  return JSON.parse(site?.content ?? '') as ISiteModel;
}

/** @returns bytes in Base64, with nothing that only Node has. */
function toBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let start = 0; start < bytes.length; start += base64ChunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(start, start + base64ChunkSize)));
  }
  return btoa(chunks.join(''));
}
