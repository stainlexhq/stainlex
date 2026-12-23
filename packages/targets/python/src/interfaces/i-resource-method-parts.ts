import type { IPythonAnnotation } from './i-python-annotation.js';
import type { IBodyResponseParts } from './i-body-response-parts.js';
import type { IPythonArgument } from './i-python-argument.js';
import type { IPythonHeaderArgument } from './i-python-header-argument.js';
import type { IPythonPathArgument } from './i-python-path-argument.js';
import type { IPythonImport } from './i-python-import.js';
import type { IResourcePageParts } from './i-resource-page-parts.js';
import type { IResourceStreamParts } from './i-resource-stream-parts.js';
import type { IUploadBodyParts } from './i-upload-body-parts.js';

/**
 * One resource method, read from the SDK model and checked writable, before its lines are written.
 */
export interface IResourceMethodParts {
  /** The method's Python name. */
  name: string;
  /**
   * What the method's docstring says first: its operation's `description`, else its `summary`
   * (`O resources/agency.py:54-55`, `O resources/block.py:54-55@b90fe1f`); `null` when it has neither.
   */
  description: string | null;
  /** Whether it is the async twin's. */
  isAsync: boolean;
  /** The base-class verb it sends through: `_get`, `_post`, `_put`, `_patch` or `_delete`. */
  verb: string;
  /** The positional path arguments, in path order; a raw body's own argument follows them in `upload`. */
  pathArgumentNames: readonly string[];
  /**
   * Every path parameter the path template is filled with, in path order: the positional ones and
   * the keyword ones (`A resources/beta/skills/versions.py:135,166-169@40155da`). Each is guarded
   * before the call (a `str` one only: an `int` of `0` is a value), and a keyword one travels in
   * the path alone, never in the query or the body.
   */
  pathTemplateArguments: readonly IPythonPathArgument[];
  /** The path as the call passes it: a string literal, or a `path_template(...)` call. */
  path: IPythonAnnotation;
  /**
   * The keyword-only arguments, in request order (`orderRequestFields`), a keyword path one among
   * them; each travels in the query or the body by its `location`.
   */
  keywordArguments: readonly IPythonArgument[];
  /**
   * The keyword-only arguments sent as headers, after the others in the signature
   * (`A resources/models.py:48,95@40155da`) and merged into `extra_headers` before the call.
   */
  headerArguments: readonly IPythonHeaderArgument[];
  /**
   * The params module, imported by name from its package, such as `card_create_params` from
   * `types`; `null` without params.
   */
  paramsModuleImport: IPythonImport | null;
  /** The params type's name, such as `CardCreateParams`; `null` without params. */
  paramsTypeName: string | null;
  /**
   * What the method returns and, unless it is paginated, what the call is cast to: the declared model,
   * a binary class, `str`, the JSON Lines decoder (`JSONLDecoder[Event]`), or the page (`SyncCursorPage[Card]`, `AsyncPaginator[Card, AsyncCursorPage[Card]]`).
   */
  response: IPythonAnnotation;
  /**
   * What the call passes as `cast_to` when it is not paginated: the response, except `NoneType` for
   * a response with no content, whose method returns `None` (task 436).
   */
  castTo: IPythonAnnotation;
  /** The binary or text response, which also sets `Accept`; `null` for a JSON model. */
  bodyResponse: IBodyResponseParts | null;
  /** How a body that is not JSON is sent; `null` for a JSON body or none. */
  upload: IUploadBodyParts | null;
  /** The `security=` argument of the call's options: the method's alternatives, or `null` to send every scheme. */
  securityArgument: string | null;
  /** Whether the method takes an `idempotency_key`: the client has an idempotency header and the method is not a GET. */
  hasIdempotencyKey: boolean;
  /** The stream a param switches on, or `null` for a method that does not stream or streams JSON Lines. */
  stream: IResourceStreamParts | null;
  /** Whether the method streams JSON Lines: its response is the decoder, and its call passes `stream=True`. */
  isJsonLinesStream: boolean;
  /** The page a paginated method returns, or `null` for a method that is not paginated. */
  page: IResourcePageParts | null;
}
