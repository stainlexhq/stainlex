import { hasStreamingMethod } from '@stainlex/sdk-model';
import {
  type ClientConstructionRenderService,
  type ILanguageProfile,
  type MethodCallRenderService,
  ReadmeSectionKind,
} from '@stainlex/writer-kit';

import {
  defaultReadmeUploadPath,
  readmeInMemoryUploadCode,
} from '../constants/readme-file-upload.constant.js';
import type {
  IReadmeSectionSource,
  ReadmeSectionBuilders,
} from '../interfaces/i-readme-section-builders.js';
import type { IReadmeSectionContext } from '../interfaces/i-readme-section-context.js';
import type { ReadmeSnippetService } from './readme-snippet.service.js';

/** The variable the streaming example assigns the stream to when the slot's `assign_to` names none. */
const defaultStreamName = 'stream';

/**
 * Writes the README's streaming-responses and file-uploads sections, from the `streaming` and
 * `file_uploads` slots (F34; OD-61 point 7).
 *
 * @remarks
 * - Each writes a value the example's `params` cannot hold, as source text through
 *   `MethodCallRenderService`: a dual-mode method's discriminator as `stream: true`, read from the
 *   method's streaming model, and the file, read from `file_param` and `file_path`.
 * - The wording is stainlex's own (OD-63 point 2), UNCONFIRMED against Stainless's README (D38).
 * - The `streaming` slot's `assign_to` names the stream variable (`const <name> = await …`, then
 *   `for await (const event of <name>)`), `stream` when unset. That it names the stream rather than
 *   each event is UNCONFIRMED: the reference says only that it is the variable the result is
 *   assigned to (`config-reference-readme-openapi-settings.md`).
 */
export class ReadmeStreamingUploadSectionService implements IReadmeSectionSource {
  /**
   * @param readmeSnippetService - builds the fences, the client construction and the calls.
   * @param methodCallRenderService - renders a slot's call with the values a section writes.
   * @param clientConstructionRenderService - writes the client's construction.
   * @param languageProfile - the target's profile, which says how each method streams in it.
   */
  constructor(
    private readonly readmeSnippetService: ReadmeSnippetService,
    private readonly methodCallRenderService: MethodCallRenderService,
    private readonly clientConstructionRenderService: ClientConstructionRenderService,
    private readonly languageProfile: ILanguageProfile,
  ) {}

  /** {@inheritDoc IReadmeSectionSource.listBuilders} */
  listBuilders(): ReadmeSectionBuilders {
    return {
      [ReadmeSectionKind.streaming]: (context) => this.buildStreaming(context),
      [ReadmeSectionKind.fileUploads]: (context) => this.buildFileUploads(context),
    };
  }

  /**
   * Writes the streaming section: the `streaming` slot's call, iterated with `for await`.
   *
   * @param context - the section context.
   * @returns the section, or `null` when no method of the SDK streams in the profile's target (a
   *   `skip` that lists `node` leaves one out of TypeScript, OD-70). Without a `streaming` slot, or
   *   with one naming a method the target does not stream (which the SDK model reports), the section
   *   has prose and no call.
   */
  buildStreaming(context: IReadmeSectionContext): string | null {
    const { model } = context;
    if (!hasStreamingMethod(model.client.methods, model.resources, [this.languageProfile.target])) {
      return null;
    }
    const lines = [
      '## Streaming responses',
      'A streaming method resolves to a stream of the events the server sends, which `for await … of` reads one at a time. A method that streams only when asked takes `stream: true`.',
    ];
    const slotCall = this.readmeSnippetService.findOwnSlotCall(context, 'streaming');
    const streaming =
      slotCall === null ? null : this.languageProfile.findWrittenStreaming(slotCall.call.method);
    if (slotCall !== null && streaming !== null) {
      const { paramDiscriminator } = streaming;
      const streamName = slotCall.example.assignTo ?? defaultStreamName;
      const call = this.methodCallRenderService.build(
        model,
        slotCall.example,
        slotCall.example.params,
        paramDiscriminator === null ? {} : { [paramDiscriminator]: 'true' },
      );
      lines.push(
        this.readmeSnippetService.fence([
          `const ${streamName} = await ${this.readmeSnippetService.renderCall(call)};`,
          this.languageProfile.renderAsyncIteration('event', streamName),
          '  console.log(event);',
          '}',
        ]),
      );
    }
    return lines.join('\n\n');
  }

  /**
   * Writes the file-uploads section: the `file_uploads` slot's call, sending a file read from disk
   * at `file_path`, then one made from bytes by `toFile`.
   *
   * @param context - the section context.
   * @returns the section, or `null` when the config sets no `file_uploads` slot, or its
   *   `file_param` names no file parameter (which the SDK model reports).
   */
  buildFileUploads(context: IReadmeSectionContext): string | null {
    const slotCall = this.readmeSnippetService.findOwnSlotCall(context, 'file_uploads');
    const fileParam = slotCall?.example.fileParam ?? null;
    if (slotCall === null || fileParam === null) {
      return null;
    }
    const { model, packageName } = context;
    const path = this.methodCallRenderService.toLiteral(
      slotCall.example.filePath ?? defaultReadmeUploadPath,
    );
    const renderUpload = (fileCode: string): string =>
      this.readmeSnippetService.renderCall(
        this.methodCallRenderService.build(model, slotCall.example, slotCall.example.params, {
          [fileParam]: fileCode,
        }),
      );
    return [
      '## File uploads',
      "A parameter that takes a file accepts a stream from Node's `fs.createReadStream`, a `File` or `Blob`, a `fetch` `Response`, or what the package's `toFile` helper makes from bytes.",
      this.readmeSnippetService.fence([
        "import fs from 'fs';",
        `import ${model.client.className}, { toFile } from '${packageName}';`,
        '',
        this.clientConstructionRenderService.build(model, []),
        '',
        "// A file on disk, read with Node's fs:",
        `await ${renderUpload(`fs.createReadStream(${path})`)};`,
        '',
        '// Bytes in memory, made a file by toFile:',
        `await ${renderUpload(readmeInMemoryUploadCode)};`,
      ]),
    ].join('\n\n');
  }
}
