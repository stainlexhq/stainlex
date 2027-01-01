import type { IGoOptionsConfig } from '@stainlex/config';

/**
 * The Go target's options, from `targets.go.options` (F23). Each is filled only from the config:
 * a key the config leaves out is absent, never defaulted. The value types are the config's own.
 */
export interface IGoOptionsModel {
  /** The module path override: `go_module_path_override`. */
  goModulePathOverride?: string;
  /** The name of the options package: `option_package_name`. */
  optionPackageName?: string;
  /** The client struct name, whose constructor is `New<Name>`: `client_name`. */
  clientName?: string;
  /** The Go version the `go` directive names: `go_language_version`. */
  goLanguageVersion?: string;
  /** The generator's code style: `code_style`. Its meaning is UNCONFIRMED. */
  codeStyle?: IGoOptionsConfig['code_style'];
  /** Whether the V2 generator is on, a flag or a string: `enable_v2`. */
  enableV2?: IGoOptionsConfig['enable_v2'];
  /** Whether nested union properties get getters: `union_property_getters`. */
  unionPropertyGetters?: boolean;
  /** Whether union names drop the `Union` suffix and `Of` prefix: `subtle_union_naming`. */
  subtleUnionNaming?: boolean;
  /** Whether the `Param` suffix is dropped (V2 only): `remove_params_suffix`. */
  removeParamsSuffix?: boolean;
  /** Whether path parameters are URI-encoded: `path_param_encoding`. */
  pathParamEncoding?: boolean;
  /** Whether HTML in JSON is escaped: `escape_html_in_json`. */
  escapeHtmlInJson?: boolean;
  /**
   * Whether nullable items in maps and arrays are pointers: `nullable_map_items`, else `true` when
   * the Go edition turns it on by default (`go.2026-04-15`, F3). It and `defaultRequestTimeout` are the
   * only options resolved here; every other field is filled from the config alone.
   */
  nullableMapItems?: boolean;
  /** Whether the `Options` field of clients is public: `back_compat_options_field_name`. */
  backCompatOptionsFieldName?: boolean;
  /**
   * Whether the client limits each attempt to its own timeout (`IClientModel.timeoutMs`):
   * `default_request_timeout`, else `true` when the Go edition turns it on by default (`go.2027-01-01`, F3).
   */
  defaultRequestTimeout?: boolean;
}
