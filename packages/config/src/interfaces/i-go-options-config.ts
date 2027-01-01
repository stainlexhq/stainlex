/**
 * The `targets.go.options` section of `stainless.yml` (F23). Every key is optional and none has a
 * default applied when read.
 */
export interface IGoOptionsConfig {
  /** Overrides the module path. */
  readonly go_module_path_override?: string;
  /** The name of the options package. */
  readonly option_package_name?: string;
  /** The client struct name; the constructor is `New<Name>`. */
  readonly client_name?: string;
  /** The Go version the `go` directive names. */
  readonly go_language_version?: string;
  /** The generator's code style. Its meaning is UNCONFIRMED: the reference does not document it. */
  readonly code_style?: 'v2' | 'v2_migration' | 'v1' | null;
  /** Turns on the V2 generator, which is not backward compatible. */
  readonly enable_v2?: boolean | string;
  /** Adds getters for nested union properties. */
  readonly union_property_getters?: boolean;
  /** Drops the `Union` suffix and the `Of` prefix from union names. */
  readonly subtle_union_naming?: boolean;
  /** Drops the `Param` suffix (V2 only). */
  readonly remove_params_suffix?: boolean;
  /** `false` stops path parameters being URI-encoded. */
  readonly path_param_encoding?: boolean;
  /** Escapes HTML in JSON, as the standard library does. */
  readonly escape_html_in_json?: boolean;
  /** Uses pointers for nullable items inside maps and arrays. */
  readonly nullable_map_items?: boolean;
  /** `false` makes the `Options` field of clients private. */
  readonly back_compat_options_field_name?: boolean;
  /** Whether requests have a default timeout: a stainlex-only key, the opt-out of `go.2027-01-01` (F3). */
  readonly default_request_timeout?: boolean;
}
