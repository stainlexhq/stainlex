import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ISecuritySchemeModel } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';

import { isClientCredentialsScheme } from '../constants/client-credentials-scheme.constant.js';
import { runtimePlaceholders } from '../constants/runtime-placeholders.constant.js';
import type { IRuntimeShipping } from '../interfaces/i-runtime-shipping.js';

/** `runtime/src/`, resolved the same way from `src/services/` and from `dist/services/`. */
const defaultRuntimeSourceDirectory = fileURLToPath(new URL('../../runtime/src/', import.meta.url));

/**
 * The typecheck-only stand-in for the generated `src/client.ts`. It exists so the runtime compiles
 * on its own, and must never reach an SDK, where the real client takes its place.
 */
const clientStandInPath = 'client.d.ts';

/**
 * The client base template (D71). It is filled and written into the generated `src/client.ts`, never
 * shipped as a file of its own, which would be a public path the reference SDK does not have (P2).
 */
const clientBaseTemplatePath = 'client-base.ts';

/**
 * The WebSocket runtime (F14): the connection and the `internal/ws/` files under it. It ships only to
 * an SDK with a written websocket method, so no other SDK carries code for a peer it never declares
 * (D23, Review Focus 4).
 */
const webSocketRuntimePath = 'core/websocket.ts';
const webSocketRuntimeDirectory = 'internal/ws/';

/**
 * The OAuth2 client-credentials token manager (F11 contract 6, protocol task 44). It ships only in
 * an SDK with an OAuth2 scheme that has a token URL (protocol task 45): every other SDK would carry
 * it as dead code, and its `__security: {}` would move an older edition's output (Review Focus 4).
 */
const oauthTokenManagerPath = 'internal/oauth.ts';

/**
 * `createClient` (F21, `enable_treeshaking`). It ships only in an SDK with the option on: every other
 * SDK would carry it as dead code, and its `Partial<Client>` type would be a public name the
 * reference SDK does not have.
 */
const treeShakableRuntimePath = 'tree-shakable.ts';

/** The page machinery, which ships only in an SDK with a pagination scheme (H-M7 11). */
const paginationRuntimePath = 'core/pagination.ts';

/** What ships when the caller says nothing: no tree shaking, and the page machinery. */
const defaultRuntimeShipping: IRuntimeShipping = { isTreeShakable: false, isPaged: true };

/**
 * The vendored qs (`internal/qs/`, a fork of neoqs with its BSD-3 licence) and the encoder that uses
 * it. They ship only in an SDK with a non-primitive query parameter (`isQueryStringLibraryShipped`),
 * the encoder in place of the runtime's own `internal/utils/query.ts`, as hypeman-ts `22f83f9d` ships
 * them; every other SDK keeps the runtime's encoder and carries no qs.
 */
const queryStringLibraryDirectory = 'internal/qs/';
const queryStringEncoderPath = 'internal/utils/query-qs.ts';
const runtimeQueryEncoderPath = 'internal/utils/query.ts';

/**
 * The encoder that takes plain values alone and throws for any other, in place of the runtime's own in
 * an SDK with no other query parameter (`isScalarQueryEncoderShipped`), as isaacus-typescript
 * `3c85fd30` ships.
 */
const scalarQueryEncoderPath = 'internal/utils/query-scalar.ts';

/** The runtime's own unit tests. They test the runtime here and never ship. */
const runtimeSpecSuffix = '.spec.ts';

/**
 * Copies the SDK runtime files (`runtime/src/**`) into the SDK's `src/`, renaming the runtime's
 * placeholders for the SDK (architecture v2, SDK runtime files), and reads the client base template.
 *
 * @remarks
 * The runtime files are hand-written SDK code shaped like the reference SDK, so apart from the three
 * placeholder names they are copied byte for byte: `BaseStainlexClient` becomes `Base<Client>`, which
 * the runtime types its client as; `StainlexClient` becomes the client class; `StainlexError` becomes
 * the root error class (F16). The runtime's specs, its client stand-in and the client base template
 * are left behind, and so is the OAuth2 token manager unless a scheme has a token URL, and the
 * WebSocket runtime in an SDK without a websocket method, and the vendored qs and its encoder, which
 * `addQueryStringLibrary` adds. `core/pagination.ts` ships only in an SDK with a pagination scheme,
 * as only there the client base writes `getAPIList` and `requestAPIList`, which use it: H and I, with
 * none, ship neither (H-M7 11; this narrows N1, which read AN, an SDK that pages). A templated runtime file, such as `core/streaming.ts` (M2-Q23) or
 * `internal/uploads.ts` (M2-Q21), is read with its slot markers like any other; the writer fills it
 * from its own slot set before it ships (`StreamingHandlerFillService`, `MultipartFormatFillService`).
 */
export class RuntimeFilesService {
  /**
   * @param runtimeSourceDirectory - the runtime tree to copy; this package's `runtime/src/` by default.
   */
  constructor(private readonly runtimeSourceDirectory: string = defaultRuntimeSourceDirectory) {}

  /**
   * Reads every runtime file that ships, renamed for one SDK.
   *
   * @param clientClassName - the SDK's client class, for example `Acme`.
   * @param shipsWebSocketRuntime - whether the SDK has a written websocket method
   *   (`hasWrittenWebSocketMethod`), so `core/websocket.ts` and `internal/ws/` ship too.
   * @param securitySchemes - the client's security schemes: an OAuth2 one with a token URL ships
   *   `internal/oauth.ts`.
   * @param shipping - whether `tree-shakable.ts` and `core/pagination.ts` ship; by default the first
   *   does not and the second does.
   * @returns the files at `src/<path inside runtime/src>`, sorted by path so output order never
   *   depends on the file system (P3).
   */
  async readRuntimeFiles(
    clientClassName: string,
    shipsWebSocketRuntime: boolean,
    securitySchemes: readonly ISecuritySchemeModel[],
    { isTreeShakable, isPaged }: IRuntimeShipping = defaultRuntimeShipping,
  ): Promise<IOutputFile[]> {
    const isTokenManagerShipped = securitySchemes.some(isClientCredentialsScheme);
    const relativePaths = (await this.listShippedPaths(shipsWebSocketRuntime))
      .filter((path) => isTokenManagerShipped || path !== oauthTokenManagerPath)
      .filter((path) => isTreeShakable || path !== treeShakableRuntimePath)
      .filter((path) => isPaged || path !== paginationRuntimePath)
      .sort();
    return Promise.all(
      relativePaths.map(async (relativePath) => {
        const content = await readFile(join(this.runtimeSourceDirectory, relativePath), 'utf8');
        return {
          path: `src/${relativePath}`,
          content: this.renamePlaceholders(content, clientClassName, isTreeShakable),
        };
      }),
    );
  }

  /**
   * Adds the vendored qs to the runtime files of an SDK that encodes its query strings through it:
   * every file under `internal/qs/` as written, licence and README included, and the qs encoder
   * (`internal/utils/query-qs.ts`) as `internal/utils/query.ts`, in place of the runtime's own.
   *
   * @param runtimeFiles - the runtime files `readRuntimeFiles` read for the SDK.
   * @returns the runtime files with the qs files added and the encoder replaced, sorted by path (P3).
   * @remarks
   * The qs encoder keeps the query template's slots and exports (`queryFormat`, `stringifyQuery`),
   * so `fillQueryFormat`, the client base and a form-encoded body's import read it as they read the
   * runtime's own.
   */
  async addQueryStringLibrary(runtimeFiles: readonly IOutputFile[]): Promise<IOutputFile[]> {
    const qsPaths = (await this.listRuntimePaths()).filter((path) =>
      path.startsWith(queryStringLibraryDirectory),
    );
    const [encodedFiles, qsFiles] = await Promise.all([
      this.replaceQueryEncoder(runtimeFiles, queryStringEncoderPath),
      Promise.all(
        qsPaths.map(async (relativePath) => ({
          path: `src/${relativePath}`,
          content: await readFile(join(this.runtimeSourceDirectory, relativePath), 'utf8'),
        })),
      ),
    ]);
    return [...encodedFiles, ...qsFiles].sort((first, second) =>
      first.path < second.path ? -1 : 1,
    );
  }

  /**
   * Writes the scalar query encoder (`internal/utils/query-scalar.ts`) as `internal/utils/query.ts`, in
   * place of the runtime's own.
   *
   * @param runtimeFiles - the runtime files `readRuntimeFiles` read for the SDK.
   * @param clientClassName - the SDK's client class, which names the error the encoder throws.
   * @returns the runtime files with the encoder replaced, in the same order.
   */
  async useScalarQueryEncoder(
    runtimeFiles: readonly IOutputFile[],
    clientClassName: string,
  ): Promise<IOutputFile[]> {
    const files = await this.replaceQueryEncoder(runtimeFiles, scalarQueryEncoderPath);
    return files.map((file) =>
      file.path === `src/${runtimeQueryEncoderPath}`
        ? { ...file, content: this.renamePlaceholders(file.content, clientClassName, false) }
        : file,
    );
  }

  /**
   * Gives `internal/utils/query.ts` the content of another encoder of the runtime, unrenamed. Each
   * keeps the query template's slots and exports.
   */
  private async replaceQueryEncoder(
    runtimeFiles: readonly IOutputFile[],
    encoderPath: string,
  ): Promise<IOutputFile[]> {
    const content = await readFile(join(this.runtimeSourceDirectory, encoderPath), 'utf8');
    return runtimeFiles.map((file) =>
      file.path === `src/${runtimeQueryEncoderPath}` ? { path: file.path, content } : file,
    );
  }

  /**
   * Renames the runtime's placeholder class names for one SDK, in a runtime file or in the
   * client base template: the one place they are renamed.
   *
   * @param text - the runtime text.
   * @param clientClassName - the SDK's client class, for example `Acme`.
   * @param isTreeShakable - whether the SDK has `enable_treeshaking` on: only then is
   *   `BaseStainlexClient` the split-off `Base<Client>`; without it, it is the client class (H-M7 13).
   * @returns the text with `BaseStainlexClient`, `StainlexClient`, `StainlexError` and
   *   `PartialStainlexClient` renamed.
   */
  renamePlaceholders(text: string, clientClassName: string, isTreeShakable: boolean): string {
    return runtimePlaceholders.reduce(
      (renamed, { pattern, prefix, suffix, isClientBase }) =>
        renamed.replace(
          pattern,
          `${isClientBase && !isTreeShakable ? '' : prefix}${clientClassName}${suffix}`,
        ),
      text,
    );
  }

  /**
   * Reads the client base template, `runtime/src/client-base.ts`, as written: placeholders and slot
   * markers included, for `ClientBaseTemplateService.buildClientBase` to rename and fill.
   *
   * @returns the template's text.
   */
  async readClientBaseTemplate(): Promise<string> {
    return readFile(join(this.runtimeSourceDirectory, clientBaseTemplatePath), 'utf8');
  }

  /**
   * Lists the runtime files that ship, as POSIX paths relative to `runtime/src/`.
   *
   * @param shipsWebSocketRuntime - whether the WebSocket runtime ships.
   */
  private async listShippedPaths(shipsWebSocketRuntime: boolean): Promise<string[]> {
    return (await this.listRuntimePaths()).filter(
      (path) =>
        path !== clientStandInPath &&
        path !== clientBaseTemplatePath &&
        path !== queryStringEncoderPath &&
        path !== scalarQueryEncoderPath &&
        !path.startsWith(queryStringLibraryDirectory) &&
        (shipsWebSocketRuntime || !this.isWebSocketRuntimePath(path)),
    );
  }

  /** Lists every runtime file but the specs, as POSIX paths relative to `runtime/src/`. */
  private async listRuntimePaths(): Promise<string[]> {
    const entries = await readdir(this.runtimeSourceDirectory, {
      recursive: true,
      withFileTypes: true,
    });
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) =>
        relative(this.runtimeSourceDirectory, join(entry.parentPath, entry.name))
          .split(sep)
          .join('/'),
      )
      .filter((path) => !path.endsWith(runtimeSpecSuffix));
  }

  /**
   * Whether a runtime path is part of the WebSocket runtime.
   *
   * @param path - a POSIX path relative to `runtime/src/`.
   * @returns `true` for `core/websocket.ts` and every file under `internal/ws/`.
   */
  private isWebSocketRuntimePath(path: string): boolean {
    return path === webSocketRuntimePath || path.startsWith(webSocketRuntimeDirectory);
  }
}
