/**
 * What kind of SDK-model shape a target writer cannot write yet (design §3C, G22, G47-I5).
 *
 * @remarks
 * Every refusal a writer makes is one of these, found at the SDK-model stage by the writer's
 * `ITargetWriter.inspect`, so `lint` and `build` report the same `Unsupported/NotYetWritten` findings.
 * One kind per distinct refusal, so a finding can be told apart without parsing its text.
 */
export enum UnwritableShapeKind {
  /** A JSON request body that yields no body parameter (`UnmodelledShapeKind.jsonBodyWithoutFields`). */
  jsonBodyWithoutFields = 'jsonBodyWithoutFields',
  /**
   * A multipart request body that reaches a declared model holding a file
   * (`UnmodelledShapeKind.fileInDeclaredModel`, F15). Still refused once uploads are written (M2b
   * task 69): a declared model is typed once for all its uses, so typing its file as an upload would
   * leak into its JSON uses.
   */
  fileInDeclaredModel = 'fileInDeclaredModel',
  /** A method whose HTTP verb the client has no helper for. */
  httpMethod = 'httpMethod',
  /**
   * A request body no encoding writes yet. Since M2b (task 69) multipart, form-urlencoded, binary and
   * text bodies are written, and since M5c (task 497) so are NDJSON ones, so only a JSON Lines body
   * that is not NDJSON (`application/jsonl`, `application/x-jsonl`) is (M2-Q22).
   */
  nonJsonRequestBody = 'nonJsonRequestBody',
  /**
   * A paginated method whose request body is multipart (F15): the page request is sent with plain
   * options, so its body would not be encoded as a form (M2b task 69).
   */
  paginatedMultipartBody = 'paginatedMultipartBody',
  /**
   * A request media type that `x-stainless-only` keeps from the target although it was chosen: only
   * when no media type serves every generated target (MB-5's conflict).
   */
  excludedMediaType = 'excludedMediaType',
  /**
   * A success response media type that `x-stainless-only` keeps from the target although it was
   * chosen: only when no media type serves every generated target (MB-5's conflict).
   */
  excludedResponseMediaType = 'excludedResponseMediaType',
  /** An `x-stainless-naming` override for the target. */
  namingOverride = 'namingOverride',
  /** Params sent in a header or a cookie. */
  paramsLocation = 'paramsLocation',
  /** A params field or argument whose local name is reserved, or already used in the method or by another argument. */
  unsafeLocalName = 'unsafeLocalName',
  /** Two params fields of one name, as a field renamed by `x-stainless-param` to another field's name. */
  duplicateParamsField = 'duplicateParamsField',
  /** An `allOf` composition whose parts declare one property with different types. */
  intersection = 'intersection',
  /**
   * An index signature no widening can satisfy: a property or an index that does not fit the index
   * signature a composed model declares, or extras beside an `allOf` part no object can merge.
   */
  indexSignatureConflict = 'indexSignatureConflict',
  /**
   * Declared models written as type aliases of each other in a cycle, which TypeScript rejects
   * (TS2456).
   */
  aliasCycle = 'aliasCycle',
  /** A nested type that would hide a model of the same name inside its namespace. */
  hiddenModel = 'hiddenModel',
  /** A written type that uses a model the target leaves out. */
  excludedModelUsed = 'excludedModelUsed',
  /** A query or path parameter serialised with `content` (a JSON string) instead of `style`. */
  contentSerialisedParameter = 'contentSerialisedParameter',
  /** A header parameter whose type `toString()` cannot send: one with no type, or an object. */
  headerParameterType = 'headerParameterType',
  /** A path parameter that is a list or an object, which no URL segment carries without a serialisation. */
  pathParameterType = 'pathParameterType',
  /** A `custom: true` resource. */
  customResource = 'customResource',
  /** Two things the target would write to one file. */
  filePathCollision = 'filePathCollision',
  /** A client method, or a top-level resource, named like another member of the client. */
  clientMemberCollision = 'clientMemberCollision',
  /**
   * A security scheme whose credentials the target cannot send: an API key in a cookie whose name is
   * not an HTTP token, which the TypeScript SDK would send as a header name (M5c task 509). OAuth2
   * client credentials are written from protocol task 45. A digest scheme is skipped with a Warning,
   * not refused.
   */
  unsupportedSecurityScheme = 'unsupportedSecurityScheme',
  /**
   * An `x-stainless-auth` key on a scheme it does not apply to (`scheme_keyword` beside an API key,
   * `disable_base64` beside anything but basic), which the writer would drop silently.
   */
  misplacedAuthKey = 'misplacedAuthKey',
  /**
   * Written operations that need credentials no client option supplies (P12-b). A client option
   * bound to a digest scheme does not count, since digest is not written for TypeScript.
   */
  missingCredentialOption = 'missingCredentialOption',
  /**
   * A client option bound to a security scheme whose `send_*` transport sends it anywhere but where
   * the scheme sends it. The scheme alone sends a bound option, so per-endpoint security can leave
   * it out; a transport elsewhere would be dropped silently (task 26 concern 7, decision OD-32,
   * UNCONFIRMED).
   */
  authBoundTransport = 'authBoundTransport',
  /**
   * Two security schemes that would write the same HTTP header, compared case-insensitively (bearer
   * and basic both write `Authorization`), so one credential would replace the other.
   */
  duplicateAuthHeader = 'duplicateAuthHeader',
  /**
   * A `number`, `integer` or `boolean` client option that reads an environment variable. An
   * environment variable is a string, and no source says how Stainless converts it, so a typed SDK
   * could only write a binding that does not compile (ruling OD-14, UNCONFIRMED).
   */
  nonStringEnvironmentOption = 'nonStringEnvironmentOption',
  /**
   * An environment whose URL starts `//`. It raises only `Environment/ProtocolRelativeURL` (Note),
   * but no request URL can be built from it without a base, and no source says which base Stainless
   * resolves it against, so it is refused rather than rewritten (ruling OD-21, UNCONFIRMED).
   */
  protocolRelativeEnvironment = 'protocolRelativeEnvironment',
  /**
   * A client option that fills a path parameter (`send_as_path_param`) whose type its own `type`
   * cannot be assigned to, such as an `integer` option for a `string` parameter. The fallback would
   * not compile, and no source says how Stainless converts it (F10, UNCONFIRMED). Unconfirmed name.
   */
  pathTransportTypeMismatch = 'pathTransportTypeMismatch',
  /** Object types nested deeper than the writer's formatter can format. */
  nestingDepth = 'nestingDepth',
  /**
   * An `allOf` that no one test value satisfies: scalars with no common value, lists whose items
   * cannot be narrowed to one, a list beside own properties, two unions of non-objects, or parts that
   * are not all objects, lists or scalars. A scalar beside an object, array, union or model part is
   * not this: it is a value with no valid derivation, left out with `Test/ValueOmitted` (F35,
   * task 124). Its parts may be lists or non-object parts, not only scalars.
   */
  unsatisfiableComposition = 'unsatisfiableComposition',
  /**
   * A union whose every variant the config or the spec excludes from the target, where nothing can
   * be omitted with it: a response type, `additionalProperties`, an unmerged part or a declared
   * model that is a union. A property, parameter or union variant holding one is omitted instead.
   */
  emptyUnion = 'emptyUnion',
  /**
   * A value no test can send (F35, D41): a scalar whose `pattern` or lengths no value is derived
   * for, a list whose bounds or items allow none, or a required property with no finite value.
   */
  testValue = 'testValue',
  /**
   * A WebSocket method (F14) whose path has path parameters: its classes take the client and the
   * connection options only, so no value could fill them.
   */
  webSocketPathParameter = 'webSocketPathParameter',
  /**
   * A WebSocket method (F14) whose server events are not all objects declaring the discriminator, or
   * whose query is not an object: the runtime's connection class cannot be typed with them. An event
   * without the discriminator, or whose discriminator is no enum, never reaches this: the SDK model
   * skips it with a Warning (F14 contract 1). What is left is a variant whose discriminator property
   * TypeScript leaves out, or a non-object query, for which no source documents a behaviour (phase 2).
   */
  webSocketEventShape = 'webSocketEventShape',
  /**
   * A WebSocket method (F14) whose event or query type name another written type already has, which
   * would declare or export one name twice.
   */
  webSocketTypeNameClash = 'webSocketTypeNameClash',
  /**
   * A streaming method (F14) in a form the writer does not write (M2b task 73): a dual-mode JSON
   * Lines stream, a dual-mode method whose non-streaming response is not JSON or is unwrapped from
   * an envelope, a `param_discriminator` that is no params field, or a paginated stream.
   */
  streamingMethodShape = 'streamingMethodShape',
  /**
   * A webhook-unwrap method (F17) whose key option is not a string: `standardwebhooks` builds its
   * verifier from a string key.
   */
  webhookKeyOptionType = 'webhookKeyOptionType',
  /**
   * A webhook-unwrap method (F17) whose event type name another written type already has, which
   * would declare or export one name twice.
   */
  webhookEventTypeNameClash = 'webhookEventTypeNameClash',
  /**
   * A declared model used on both sides of the wire whose Param form name (TS-2, `<Name>Param` in
   * TypeScript) another written type already has, which would declare or export one name twice.
   */
  paramVariantTypeNameClash = 'paramVariantTypeNameClash',
  /**
   * A shape the Python or Go writer does not write (M5a task 417, M5b task 460, each replacing its
   * walking skeleton's scope check), the reason in the description: one its writer services throw
   * on, one a rule refuses because no pinned SDK shows it (design §3.0.1), or one design §5
   * re-owns. Unconfirmed name.
   */
  notYetWritten = 'notYetWritten',
  /**
   * Two methods the generated MCP server exposes whose `mcp.tool_name` is the same (F31, M9 task 760). It stops
   * the server, not the SDK (`IUnwritableShape.mcpServerAdvice`).
   */
  mcpToolNameCollision = 'mcpToolNameCollision',
  /**
   * A credential option with neither a `read_env` nor a default, for an SDK with an MCP server (F31, M9 task 760):
   * the server over stdio and its bundle take credentials from environment variables alone.
   */
  mcpCredentialWithoutEnvironmentVariable = 'mcpCredentialWithoutEnvironmentVariable',
  /** An `mcp_server.publish.docker` that asks for a Docker image and gives it no name (F31, F39, M9 task 758). */
  mcpDockerImageWithoutName = 'mcpDockerImageWithoutName',
  /**
   * An `mcp_server.publish.docker` released in another GitHub environment than npm with a token (R94): the release
   * doctor's one job could not see both logins.
   */
  mcpDockerReleaseEnvironment = 'mcpDockerReleaseEnvironment',
}
