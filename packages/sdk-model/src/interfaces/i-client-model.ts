import type { PackageManager } from '../enums/package-manager.enum.js';
import type { IBrowserModel } from './i-browser-model.js';
import type { IClientOptionModel } from './i-client-option-model.js';
import type { IEnvironmentModel } from './i-environment-model.js';
import type { IHeaderEntryModel } from './i-header-entry-model.js';
import type { ILicenseModel } from './i-license-model.js';
import type { IMethodModel } from './i-method-model.js';
import type { IRetryPolicyModel } from './i-retry-policy-model.js';
import type { ISecuritySchemeModel } from './i-security-scheme-model.js';

/**
 * The generated client class and everything its constructor controls (F10, F12).
 */
export interface IClientModel {
  /** The class name, PascalCase: `organization.name` `acme` becomes `Acme`. */
  className: string;
  /** The prefix of the client's own environment variables, such as `ACME` in `ACME_BASE_URL`. */
  environmentVariablePrefix: string;
  /** The constructor options, in the config's source order. */
  options: readonly IClientOptionModel[];
  /**
   * The security schemes the options supply credentials for, in the order the options first name
   * them, each once. A scheme the spec does not define, or of a kind not modelled, has no entry.
   */
  securitySchemes: readonly ISecuritySchemeModel[];
  /**
   * The options the generated test client sets so every written operation's security is met
   * (`SecurityRequirementService.selectTestCredentialOptions`): for the root list and then each
   * written operation's alternatives in source order, the first alternative every scheme of which an
   * option supplies, nullable or not, is added unless a non-empty alternative is already met; a
   * `{}` alternative never counts as met (R51). Empty when there is none. Generated tests read it
   * from F35 (M2c tasks 122 and 138).
   */
  testCredentialOptionNames: readonly string[];
  /**
   * Whether the root security holds an empty alternative (`{}`), so any request may go without a
   * credential. The Honcho pin, `[{HTTPBearer: []}, {}]`, writes no `_validate_headers`
   * (`H src/honcho_core/_client.py@9be4f05`, R51). An operation's own `{}` does not count (R55).
   */
  isAuthenticationOptional: boolean;
  /**
   * The headers sent on every request, from `client_settings.default_headers`, in the config's
   * source order (F10 contract 7). A caller's own default or per-request header overrides them.
   */
  defaultHeaders: readonly IHeaderEntryModel[];
  /** The environments, in the config's source order. The first is the default. */
  environments: readonly IEnvironmentModel[];
  /** The default retry policy. */
  retryPolicy: IRetryPolicyModel;
  /**
   * Whether each operation sends only the credentials its own `security` lists: on from edition
   * `2026-01-30`, unless `settings.per_endpoint_security: false` (F11 target contract 5). When off,
   * every supplied credential is sent on every request.
   */
  isPerEndpointSecurity: boolean;
  /**
   * Whether `settings.require_websocket_dependencies` is `true`: the WebSocket dependencies are
   * listed as required rather than optional. In TypeScript that is `ws` as a peer dependency that is
   * not optional (F14, MB-6).
   */
  requiresWebSocketDependencies: boolean;
  /** The SDK's licence, from `settings.license`: Apache-2.0 when it is absent (F34). */
  license: ILicenseModel;
  /**
   * The comment text from `settings.file_header`, as written, placed at the top of every generated
   * source file, or `null` when the config sets none (F34).
   */
  fileHeader: string | null;
  /**
   * The header a non-GET request sends its idempotency key in, from
   * `client_settings.idempotency.header`, or `null` when the config sets none and no key is sent
   * (F12 contract 7).
   */
  idempotencyHeader: string | null;
  /**
   * Whether requests leave out the platform headers, `X-Stainless-Retry-Count` and
   * `X-Stainless-Timeout`, from `client_settings.omit_stainless_headers`; `false` when unset (F18
   * contract 10). The `User-Agent` is sent either way.
   */
  isStainlessHeadersOmitted: boolean;
  /**
   * The browser guard and the headers sent from a browser-like runtime, from
   * `targets.typescript.options.browser`; `disallow` with no message or headers when unset (F21
   * acceptance 6, M2c task 117).
   */
  browser: IBrowserModel;
  /**
   * The package manager the SDK's `scripts/bootstrap`, `scripts/format`, `scripts/lint` and CI
   * workflow use, from `targets.typescript.options.package_manager`; when unset, `pnpm` from
   * edition `typescript.2025-10-10` and `yarn` before it (F21, F34, M2c task 107).
   */
  packageManager: PackageManager;
  /**
   * Whether `targets.typescript.options.enable_treeshaking` is `true`: the TypeScript SDK writes a base
   * class per resource, `src/tree-shakable.ts` and the doubled generated tests; `false` when unset
   * (F21, M5c task 507).
   */
  isTreeShakable: boolean;
  /** The default timeout of one attempt. */
  timeoutMs: number;
  /**
   * The methods that sit directly on the client, from `resources.$client.methods`, in the config's
   * source order, such as `client.health()` (F6).
   */
  methods: readonly IMethodModel[];
}
