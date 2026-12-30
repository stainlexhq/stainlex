/**
 * The exact refusal messages of each Go fixture's build after M7 fix round 1, Go B3 (task 636,
 * 2026-12-05), per fixture in its codes' order, each code's messages sorted. A round that changes a
 * fixture's refusals updates its list here, beside its counts in `go-parity-expectations.ts`.
 *
 * @remarks
 * What is left is part B's (task 636): inline objects, models declared outside a written resource
 * (OneBusAway's `$shared` models on v1), params forms, responses (whole, enveloped or composed), a
 * named whole body, headers, unions and pagination of an item that is not a declared object model;
 * and OneBusAway's GO1 (a Warning since task 636's Python part). Since B2 writes sub-resources, anthropic's
 * `beta.*` and `messages.batches` methods are inspected, so their own refusals are listed. Since B3
 * writes a v2 method's own response struct, no v2 `its response` refusal is left; OneBusAway's 28
 * (v1, `allOf` envelopes over `$shared` models) stay. Since B3-v1 writes v1's `shared/shared.go`,
 * OneBusAway's two `$shared` models are placed; since it writes v1 inline objects, `References`'
 * six properties (lists of inline objects) are written too; since it writes a v1 method's own
 * response struct embedding its `allOf` model, the 28 `its response` refusals go. GO1 is a
 * Warning since task 636's Python part, so nothing refuses OneBusAway's build. Since task 639 (fix
 * round 4, B5) v2 writes an enum inside a body object, maps and lists of inline objects and a raw
 * body beside query params, so nothing refuses hypeman's build either. Since its B4 headers part, a
 * header the client sends itself is no params field, so anthropic's header refusals go. Since task
 * 639 Go 4d fix round 1 (D113), Go leaves out a declared model no method reaches: the derived
 * anthropic config links no `stream_event_model`, so its stream event models (`MessageStreamEvent`,
 * its six members) and the deltas only they reach (`CitationsDelta`, `BetaCitationsDelta`,
 * `BetaMessageDeltaUsage`) are unreached, and their 10 refusals go (91 to 81). Since M18 task 1311
 * a message names no owner: `F23 (M5)` moved to the finding's `detail`. Since task 1312 every
 * refusal comes from a registry row, so each message is the row's user phrase for its member, the
 * set and the count unchanged (81). Since M18 tasks 1421 to 1423 (unknown values, and nullable lists and maps
 * in v2 params) the params forms of `JSONOutputFormat`, `BetaJSONOutputFormat` and
 * `BetaRequestMCPServerToolConfiguration` are written, and since the page-item rework of tasks 1431 and 1434
 * (`PaginationSchemeService.listItemRefusals`) `beta.files.list`, `beta.skills.list` and
 * `beta.skills.versions.list` are: 6 go (81 to 75, 2026-12-24). Since M18 task 1313 each message ends with
 * its remedy (`--skip-unsupported`, and for a method `skip: [go]` too). Since v2 writes inline enums and objects in the
 * models a request sends (2026-12-30), eight request models go (`Base64ImageSource`, `BetaBase64ImageSource`,
 * `BetaContainerParams`, `BetaSkillParams` and the four `ThinkingConfigAdaptive` and `ThinkingConfigEnabled` ones) and
 * so does `speed` of two methods. The twelve models still refused are now named once per field that refuses them, 18
 * in place of 12: 75 to 71.
 */
export const goParityRefusals: ReadonlyMap<string, readonly string[]> = new Map([
  [
    'anthropic-sdk-go-1.31.0',
    [
      'The go SDK cannot include `BetaCacheControlEphemeral` yet: properties of this type are not supported (`ttl`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `BetaContentBlockSource` yet: properties of this type are not supported (`content`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `BetaContentBlock` yet: models of this kind are not supported. Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `BetaContextManagementConfig` yet: properties of this type are not supported (`edits`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `BetaIterationsUsage` yet: models of this kind are not supported. Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `BetaMCPToolset` yet: properties of this type are not supported (`cache_control`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `BetaMessageBatchIndividualResponse` yet: properties of this type are not supported (`result`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `BetaMessage` yet: properties of this type are not supported (`content`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `BetaMessage` yet: properties of this type are not supported (`context_management`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `BetaOutputConfig` yet: properties of this type are not supported (`format`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `BetaRequestDocumentBlock` yet: properties of this type are not supported (`cache_control`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `BetaRequestDocumentBlock` yet: properties of this type are not supported (`citations`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `BetaRequestDocumentBlock` yet: properties of this type are not supported (`source`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `BetaRequestMCPServerURLDefinition` yet: properties of this type are not supported (`tool_configuration`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `BetaThinkingConfigParam` yet: models of this kind are not supported. Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `BetaToolChoice` yet: models of this kind are not supported. Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `BetaTool` yet: properties of this type are not supported (`cache_control`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `BetaTool` yet: properties of this type are not supported (`input_schema`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `BetaTool` yet: properties of this type are not supported (`type`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `BetaUsage` yet: properties of this type are not supported (`iterations`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `CacheControlEphemeral` yet: properties of this type are not supported (`ttl`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `ContentBlockSource` yet: properties of this type are not supported (`content`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `ContentBlock` yet: models of this kind are not supported. Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `ErrorResponse` yet: properties of this type are not supported (`error`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `MessageBatchIndividualResponse` yet: properties of this type are not supported (`result`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `Message` yet: properties of this type are not supported (`content`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `OutputConfig` yet: properties of this type are not supported (`format`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `ThinkingConfigParam` yet: models of this kind are not supported. Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `ToolChoice` yet: models of this kind are not supported. Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `Tool` yet: properties of this type are not supported (`cache_control`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `Tool` yet: properties of this type are not supported (`input_schema`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `Tool` yet: properties of this type are not supported (`type`). Build with `--skip-unsupported` to leave it out with the methods and models that use it.',
      'The go SDK cannot include `beta.messages.batches.create` yet: parameters of this type or location are not supported (`requests`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.messages.count_tokens` yet: parameters of this type or location are not supported (`cache_control`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.messages.count_tokens` yet: parameters of this type or location are not supported (`context_management`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.messages.count_tokens` yet: parameters of this type or location are not supported (`mcp_servers`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.messages.count_tokens` yet: parameters of this type or location are not supported (`messages`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.messages.count_tokens` yet: parameters of this type or location are not supported (`output_config`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.messages.count_tokens` yet: parameters of this type or location are not supported (`output_format`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.messages.count_tokens` yet: parameters of this type or location are not supported (`system`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.messages.count_tokens` yet: parameters of this type or location are not supported (`thinking`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.messages.count_tokens` yet: parameters of this type or location are not supported (`tool_choice`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.messages.count_tokens` yet: parameters of this type or location are not supported (`tools`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.messages.create` yet: parameters of this type or location are not supported (`cache_control`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.messages.create` yet: parameters of this type or location are not supported (`container`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.messages.create` yet: parameters of this type or location are not supported (`context_management`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.messages.create` yet: parameters of this type or location are not supported (`mcp_servers`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.messages.create` yet: parameters of this type or location are not supported (`messages`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.messages.create` yet: parameters of this type or location are not supported (`output_config`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.messages.create` yet: parameters of this type or location are not supported (`output_format`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.messages.create` yet: parameters of this type or location are not supported (`system`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.messages.create` yet: parameters of this type or location are not supported (`thinking`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.messages.create` yet: parameters of this type or location are not supported (`tool_choice`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.messages.create` yet: parameters of this type or location are not supported (`tools`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.skills.create` yet: parameters of this type or location are not supported (`files`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `beta.skills.versions.create` yet: parameters of this type or location are not supported (`files`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `messages.batches.create` yet: parameters of this type or location are not supported (`requests`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `messages.count_tokens` yet: parameters of this type or location are not supported (`cache_control`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `messages.count_tokens` yet: parameters of this type or location are not supported (`messages`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `messages.count_tokens` yet: parameters of this type or location are not supported (`output_config`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `messages.count_tokens` yet: parameters of this type or location are not supported (`system`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `messages.count_tokens` yet: parameters of this type or location are not supported (`thinking`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `messages.count_tokens` yet: parameters of this type or location are not supported (`tool_choice`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `messages.count_tokens` yet: parameters of this type or location are not supported (`tools`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `messages.create` yet: parameters of this type or location are not supported (`cache_control`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `messages.create` yet: parameters of this type or location are not supported (`messages`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `messages.create` yet: parameters of this type or location are not supported (`output_config`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `messages.create` yet: parameters of this type or location are not supported (`system`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `messages.create` yet: parameters of this type or location are not supported (`thinking`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `messages.create` yet: parameters of this type or location are not supported (`tool_choice`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
      'The go SDK cannot include `messages.create` yet: parameters of this type or location are not supported (`tools`). Skip it with `skip: [go]` on the method, or build with `--skip-unsupported`.',
    ],
  ],
  ['hypeman-go-0.21.0', []],
  ['onebusaway-go-1.16.0', []],
]);
