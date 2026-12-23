import type { IPythonSettingsConfig } from './i-python-settings-config.js';
import type { ICustomLicenseConfig } from './i-custom-license-config.js';

/**
 * The `settings` section of `stainless.yml`, as far as stainlex reads it.
 *
 * @remarks
 * The schema types every documented `settings` key; this interface lists the three that
 * `EditionService` reads, the three the SDK model reads for methods (F6) and the one it reads for
 * model recommendations (F7), the one it reads for WebSocket dependencies (F14), the two it
 * reads for the licence and the file header (F34), and the two it reads for the generated tests
 * (F35). `normalizer` accepts `v1` and `v2` (D34).
 */
export interface ISettingsConfig {
  /** `false` opts out of per-endpoint security, which edition `2026-01-30` switches on (F11). */
  readonly per_endpoint_security?: boolean;
  /**
   * `false` keeps every schema's properties in spec order; the Python models sort them otherwise
   * (F22, task 1329). Seen in a real config only (isaacus), not in the Stainless docs (UNCONFIRMED).
   */
  readonly sort_schema_properties?: boolean;
  /** `v1` opts out of the V2 normalizer, which edition `2026-05-06` switches on (F7). */
  readonly normalizer?: 'v1' | 'v2';
  /**
   * The ambiguous placement of the top-level `prefer_title_over_refnames`, read with the same
   * meaning and `Migration/AmbiguousPlacement`; the top-level key wins (F7).
   */
  readonly prefer_title_over_refnames?: boolean;
  /** Response envelope properties, such as `data`, that methods unwrap automatically (F6). */
  readonly unwrap_response_fields?: readonly string[];
  /** `true` also unwraps an envelope that has other top-level properties (F6). */
  readonly unwrap_multiproperty_response_fields?: boolean;
  /** `false`, the only valid value, makes every parameter a named argument SDK-wide (F6). */
  readonly positional_params?: false;
  /** `true` recommends every schema that could be a model, not only repeated ones (F7). */
  readonly suggest_all_potential_models?: boolean;
  /** `true` lists the WebSocket dependencies as required rather than optional (F14, MB-6). */
  readonly require_websocket_dependencies?: boolean;
  /** The SDK's licence: `Apache-2.0` (the default), `MIT` or a custom one (F34). */
  readonly license?: 'Apache-2.0' | 'MIT' | ICustomLicenseConfig;
  /** The comment text placed at the top of every generated source file (F34). */
  readonly file_header?: string;
  /** The mock server the generated tests run against; `steady` is the only value (F35). */
  readonly mock_server?: 'steady';
  /**
   * `true` writes every test that calls the mock server as skipped (F35). The deprecated
   * `disable_tests` is copied onto it by validation.
   */
  readonly disable_mock_tests?: boolean;
  /** The settings only the Python SDK reads (F22). */
  readonly python?: IPythonSettingsConfig;
}
