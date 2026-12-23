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
 * a message names no owner: `F23 (M5)` moved to the finding's `detail`.
 */
export const goParityRefusals: ReadonlyMap<string, readonly string[]> = new Map([
  [
    'anthropic-sdk-go-1.31.0',
    [
      'The go target cannot write method beta.files.list: pagination of an item that is not a declared object model yet, so go is not built.',
      'The go target cannot write method beta.messages.batches.create: body parameter requests yet, so go is not built.',
      'The go target cannot write method beta.messages.count_tokens: body parameter cache_control yet, so go is not built.',
      'The go target cannot write method beta.messages.count_tokens: body parameter context_management yet, so go is not built.',
      'The go target cannot write method beta.messages.count_tokens: body parameter mcp_servers yet, so go is not built.',
      'The go target cannot write method beta.messages.count_tokens: body parameter messages yet, so go is not built.',
      'The go target cannot write method beta.messages.count_tokens: body parameter output_config yet, so go is not built.',
      'The go target cannot write method beta.messages.count_tokens: body parameter output_format yet, so go is not built.',
      'The go target cannot write method beta.messages.count_tokens: body parameter speed yet, so go is not built.',
      'The go target cannot write method beta.messages.count_tokens: body parameter system yet, so go is not built.',
      'The go target cannot write method beta.messages.count_tokens: body parameter thinking yet, so go is not built.',
      'The go target cannot write method beta.messages.count_tokens: body parameter tool_choice yet, so go is not built.',
      'The go target cannot write method beta.messages.count_tokens: body parameter tools yet, so go is not built.',
      'The go target cannot write method beta.messages.create: body parameter cache_control yet, so go is not built.',
      'The go target cannot write method beta.messages.create: body parameter container yet, so go is not built.',
      'The go target cannot write method beta.messages.create: body parameter context_management yet, so go is not built.',
      'The go target cannot write method beta.messages.create: body parameter mcp_servers yet, so go is not built.',
      'The go target cannot write method beta.messages.create: body parameter messages yet, so go is not built.',
      'The go target cannot write method beta.messages.create: body parameter output_config yet, so go is not built.',
      'The go target cannot write method beta.messages.create: body parameter output_format yet, so go is not built.',
      'The go target cannot write method beta.messages.create: body parameter speed yet, so go is not built.',
      'The go target cannot write method beta.messages.create: body parameter system yet, so go is not built.',
      'The go target cannot write method beta.messages.create: body parameter thinking yet, so go is not built.',
      'The go target cannot write method beta.messages.create: body parameter tool_choice yet, so go is not built.',
      'The go target cannot write method beta.messages.create: body parameter tools yet, so go is not built.',
      'The go target cannot write method beta.skills.create: body parameter files yet, so go is not built.',
      'The go target cannot write method beta.skills.list: pagination of an item that is not a declared object model yet, so go is not built.',
      'The go target cannot write method beta.skills.versions.create: body parameter files yet, so go is not built.',
      'The go target cannot write method beta.skills.versions.list: pagination of an item that is not a declared object model yet, so go is not built.',
      'The go target cannot write method messages.batches.create: body parameter requests yet, so go is not built.',
      'The go target cannot write method messages.count_tokens: body parameter cache_control yet, so go is not built.',
      'The go target cannot write method messages.count_tokens: body parameter messages yet, so go is not built.',
      'The go target cannot write method messages.count_tokens: body parameter output_config yet, so go is not built.',
      'The go target cannot write method messages.count_tokens: body parameter system yet, so go is not built.',
      'The go target cannot write method messages.count_tokens: body parameter thinking yet, so go is not built.',
      'The go target cannot write method messages.count_tokens: body parameter tool_choice yet, so go is not built.',
      'The go target cannot write method messages.count_tokens: body parameter tools yet, so go is not built.',
      'The go target cannot write method messages.create: body parameter cache_control yet, so go is not built.',
      'The go target cannot write method messages.create: body parameter messages yet, so go is not built.',
      'The go target cannot write method messages.create: body parameter output_config yet, so go is not built.',
      'The go target cannot write method messages.create: body parameter system yet, so go is not built.',
      'The go target cannot write method messages.create: body parameter thinking yet, so go is not built.',
      'The go target cannot write method messages.create: body parameter tool_choice yet, so go is not built.',
      'The go target cannot write method messages.create: body parameter tools yet, so go is not built.',
      'The go target cannot write model Base64ImageSource: its params form yet, so go is not built.',
      'The go target cannot write model BetaBase64ImageSource: its params form yet, so go is not built.',
      'The go target cannot write model BetaCacheControlEphemeral: its params form yet, so go is not built.',
      'The go target cannot write model BetaContainerParams: its params form yet, so go is not built.',
      'The go target cannot write model BetaContentBlock: not a plain object, a string enum, an open enum or a discriminated union of object models used only in responses yet, so go is not built.',
      'The go target cannot write model BetaContentBlockSource: its params form yet, so go is not built.',
      'The go target cannot write model BetaContextManagementConfig: its params form yet, so go is not built.',
      'The go target cannot write model BetaIterationsUsage: not a plain object, a string enum, an open enum or a discriminated union of object models used only in responses yet, so go is not built.',
      'The go target cannot write model BetaJSONOutputFormat: its params form yet, so go is not built.',
      'The go target cannot write model BetaMCPToolset: its params form yet, so go is not built.',
      'The go target cannot write model BetaMessage: property content yet, so go is not built.',
      'The go target cannot write model BetaMessage: property context_management yet, so go is not built.',
      'The go target cannot write model BetaMessageBatchIndividualResponse: property result yet, so go is not built.',
      'The go target cannot write model BetaOutputConfig: its params form yet, so go is not built.',
      'The go target cannot write model BetaRequestDocumentBlock: its params form yet, so go is not built.',
      'The go target cannot write model BetaRequestMCPServerToolConfiguration: its params form yet, so go is not built.',
      'The go target cannot write model BetaRequestMCPServerURLDefinition: its params form yet, so go is not built.',
      'The go target cannot write model BetaSkillParams: its params form yet, so go is not built.',
      'The go target cannot write model BetaThinkingConfigAdaptive: its params form yet, so go is not built.',
      'The go target cannot write model BetaThinkingConfigEnabled: its params form yet, so go is not built.',
      'The go target cannot write model BetaThinkingConfigParam: not a plain object, a string enum, an open enum or a discriminated union of object models used only in responses yet, so go is not built.',
      'The go target cannot write model BetaTool: its params form yet, so go is not built.',
      'The go target cannot write model BetaToolChoice: not a plain object, a string enum, an open enum or a discriminated union of object models used only in responses yet, so go is not built.',
      'The go target cannot write model BetaUsage: property iterations yet, so go is not built.',
      'The go target cannot write model CacheControlEphemeral: its params form yet, so go is not built.',
      'The go target cannot write model ContentBlock: not a plain object, a string enum, an open enum or a discriminated union of object models used only in responses yet, so go is not built.',
      'The go target cannot write model ContentBlockSource: its params form yet, so go is not built.',
      'The go target cannot write model ErrorResponse: property error yet, so go is not built.',
      'The go target cannot write model JSONOutputFormat: its params form yet, so go is not built.',
      'The go target cannot write model Message: property content yet, so go is not built.',
      'The go target cannot write model MessageBatchIndividualResponse: property result yet, so go is not built.',
      'The go target cannot write model OutputConfig: its params form yet, so go is not built.',
      'The go target cannot write model ThinkingConfigAdaptive: its params form yet, so go is not built.',
      'The go target cannot write model ThinkingConfigEnabled: its params form yet, so go is not built.',
      'The go target cannot write model ThinkingConfigParam: not a plain object, a string enum, an open enum or a discriminated union of object models used only in responses yet, so go is not built.',
      'The go target cannot write model Tool: its params form yet, so go is not built.',
      'The go target cannot write model ToolChoice: not a plain object, a string enum, an open enum or a discriminated union of object models used only in responses yet, so go is not built.',
    ],
  ],
  ['hypeman-go-0.21.0', []],
  ['onebusaway-go-1.16.0', []],
]);
