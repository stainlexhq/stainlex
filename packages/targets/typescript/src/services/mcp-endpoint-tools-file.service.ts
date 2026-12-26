import {
  HttpMethod,
  type IClientModel,
  type IMethodModel,
  type IModelDefinition,
  type IParameterModel,
  type ISdkModel,
  isParameterRequiredInSignature,
  isParamsField,
  isPositionalArgument,
  mcpServerPackageDirectory,
  ParameterLocation,
  RequestEncoding,
} from '@stainlex/sdk-model';
import type { IOutputFile, ITargetWarning } from '@stainlex/writer-kit';

import { mcpToolNameLimit } from '../constants/mcp-tool-name-limit.constant.js';
import { mcpToolTextLimits } from '../constants/mcp-tool-text-limits.constant.js';
import {
  withheldFieldPattern,
  withheldHeaderPattern,
} from '../constants/mcp-withheld-header.constant.js';
import {
  findSpreadBodyUnion,
  findWholeBodyField,
  listParamsLocations,
} from '../constants/params-argument.constant.js';
import { toPathFallbackMethod } from '../constants/path-transport.constant.js';
import type { IMcpEndpointTool, IMcpToolAnnotations } from '../interfaces/i-mcp-endpoint-tool.js';
import type { IMcpJsonSchema } from '../interfaces/i-mcp-json-schema.js';
import type { IMcpServerFileBuilder } from '../interfaces/i-mcp-server-file-builder.js';
import type { IMcpServerFileRequest } from '../interfaces/i-mcp-server-file-request.js';
import type { IMcpToolInput } from '../interfaces/i-mcp-tool-input.js';
import type { IMcpToolMethod } from '../interfaces/i-mcp-tool-method.js';
import type { IMcpWarningFinder } from '../interfaces/i-mcp-warning-finder.js';
import type { McpInputSchemaService } from './mcp-input-schema.service.js';
import type { McpToolNamingService } from './mcp-tool-naming.service.js';
import type { ResourceLayoutService } from './resource-layout.service.js';
import { toToolText } from './to-tool-text.function.js';
import type { TypeScriptNamingService } from './typescript-naming.service.js';

/** What a filter calls the methods of the client itself, as the config does. */
const clientResource = '$client';

/** A reference to a model in a schema that is written as JSON. */
const modelReferencePattern = /"\$ref":"#\/\$defs\/([^"]+)"/gu;

/** The hints of each HTTP method that has one. */
const annotationsByHttpMethod: Partial<Record<HttpMethod, IMcpToolAnnotations>> = {
  [HttpMethod.get]: { readOnlyHint: true },
  [HttpMethod.delete]: { destructiveHint: true },
  [HttpMethod.put]: { idempotentHint: true },
};

/**
 * Writes `src/endpoint-tools.json`: one tool for each method the MCP server exposes, which `--tools=all` offers (F31, D199,
 * M9 task 770).
 *
 * @remarks
 * - **Which.** Every method `mcp: false` does not hide. Which of them run is the server's policy's to say, not this list's.
 * - **Models** are written once, and the server adds to each tool the ones it uses, so the file grows with the methods and
 *   the models and not with their product.
 * - **Inputs** are the method's arguments and params fields in one object, in the shared field order. The credentials are
 *   not among them.
 * - The file is data and not TypeScript, because the compiler would take long over a literal of this size.
 */
export class McpEndpointToolsFileService implements IMcpServerFileBuilder, IMcpWarningFinder {
  /**
   * @param resourceLayoutService - lists the resources and methods the SDK has.
   * @param typeScriptNamingService - cases the method names.
   * @param mcpToolNamingService - names the tools and their inputs.
   * @param mcpInputSchemaService - writes the types.
   */
  constructor(
    private readonly resourceLayoutService: ResourceLayoutService,
    private readonly typeScriptNamingService: TypeScriptNamingService,
    private readonly mcpToolNamingService: McpToolNamingService,
    private readonly mcpInputSchemaService: McpInputSchemaService,
  ) {}

  /** {@inheritDoc IMcpServerFileBuilder.buildFiles} */
  buildFiles({ model }: IMcpServerFileRequest): Promise<readonly IOutputFile[]> {
    const definitions = new Map(model.models.map((definition) => [definition.name, definition]));
    const methods = this.listExposedMethods(model);
    const names = this.mcpToolNamingService.nameTools(methods);
    const tools = methods.map((method, index) =>
      JSON.stringify(this.buildTool(method, names[index] ?? '', model, definitions)),
    );
    const models = this.listUsedModels(tools, model.models, definitions);
    // One tool or model to a line, so that a change of one shows as such.
    const content = `{"models":{\n${models.join(',\n')}\n},"tools":[\n${tools.join(',\n')}\n]}\n`;
    return Promise.resolve([
      { path: `${mcpServerPackageDirectory}/src/endpoint-tools.json`, content },
    ]);
  }

  /**
   * Lists the tools that do not have the name the config gives them.
   *
   * @param model - the SDK model, as the TypeScript writer writes it.
   * @returns one `MCP/ToolNameChanged` per such tool, in the SDK's order, located at its `tool_name`.
   */
  listWarnings(model: ISdkModel): readonly ITargetWarning[] {
    const methods =
      (model.typescriptTarget?.mcpServer ?? null) === null ? [] : this.listExposedMethods(model);
    const names = this.mcpToolNamingService.nameTools(methods);
    return methods.flatMap(({ method, resourceNames }, index) => {
      const name = names[index] ?? '';
      const { toolName } = method.mcp;
      return toolName === null || toolName === name
        ? []
        : [
            {
              code: 'MCP/ToolNameChanged',
              specPointer: null,
              configKeyPath: `${method.configKeyPath}.mcp.tool_name`,
              description: `The tool name \`${toolName}\` of \`${[...resourceNames, method.name].join('.')}\` cannot be used as it is, so the MCP server offers the tool as \`${name}\`. Use letters, digits, \`_\` and \`-\`, at most ${String(mcpToolNameLimit.length)} of them, and a name that no other tool has`,
              detail: 'Owner: F31, phase 3 (M9 task 770).',
            },
          ];
    });
  }

  /** Lists the exposed methods, the client's own first, then each resource's, depth first. */
  private listExposedMethods(model: ISdkModel): IMcpToolMethod[] {
    const client = { methods: model.client.methods, resourceNames: [], propertyPath: [] };
    const resources = this.resourceLayoutService
      .listWrittenResources(model)
      .map(({ names, propertyPath, resource }) => ({
        methods: resource.methods,
        resourceNames: names,
        propertyPath,
      }));
    return [client, ...resources].flatMap(({ methods, resourceNames, propertyPath }) =>
      this.resourceLayoutService
        .listWrittenMethods(methods)
        .filter(({ mcp }) => mcp.isExposed)
        .map((method) => ({ method, resourceNames, propertyPath })),
    );
  }

  private buildTool(
    { method: modelMethod, resourceNames, propertyPath }: IMcpToolMethod,
    name: string,
    model: ISdkModel,
    definitions: ReadonlyMap<string, IModelDefinition>,
  ): IMcpEndpointTool {
    const method = toPathFallbackMethod(modelMethod, model.client);
    const inputs = this.mcpToolNamingService.nameInputs(
      method.parameters.filter(
        (parameter) => isPositionalArgument(parameter) || isParamsField(parameter),
      ),
    );
    const fields = inputs.filter(({ parameter }) => isParamsField(parameter));
    const spread = findSpreadBodyUnion(method) === null ? undefined : findWholeBodyField(method);
    const methodName = this.typeScriptNamingService.toCamelCase(method.name, model.casing);
    return {
      name,
      method: [...propertyPath, methodName].join('.'),
      resource: resourceNames.length === 0 ? clientResource : resourceNames.join('.'),
      operation: [HttpMethod.get, HttpMethod.head].includes(method.httpMethod) ? 'read' : 'write',
      tags: method.mcp.tags,
      description: this.describeTool(method),
      annotations: annotationsByHttpMethod[method.httpMethod] ?? {},
      inputSchema: this.buildInputSchema(
        method,
        inputs.filter(({ parameter }) => !this.isWithheld(parameter, method, model.client)),
        definitions,
      ),
      positional: inputs
        .filter(({ parameter }) => isPositionalArgument(parameter))
        .map(({ inputName }) => inputName),
      hasParams: listParamsLocations(method.parameters, method.paramsComposedModels).length > 0,
      renamed: Object.fromEntries(
        fields
          .filter(({ inputName, parameter }) => inputName !== parameter.name)
          .map(({ inputName, parameter }) => [inputName, parameter.name]),
      ),
      spread: fields.find(({ parameter }) => parameter === spread)?.inputName ?? null,
      files: inputs.flatMap(({ inputName, parameter }) =>
        this.mcpInputSchemaService
          .listFilePaths(parameter.type)
          .map((path) => [inputName, ...path]),
      ),
    };
  }

  /** Says what a tool does: the first of the config's text, the spec's two and the request that says anything. */
  private describeTool({ description, httpMethod, mcp, path, summary }: IMethodModel): string {
    const texts = [mcp.description, summary, description].map((text) =>
      toToolText(text ?? '', mcpToolTextLimits.toolDescription),
    );
    const request = `${httpMethod.toUpperCase()} ${path}`;
    return (
      texts.find((text) => text !== '') ?? toToolText(request, mcpToolTextLimits.toolDescription)
    );
  }

  /** Whether an input would set what only the server's API client may, or what the server refuses in every request. */
  private isWithheld(
    { location, wireName }: IParameterModel,
    { requestEncoding }: IMethodModel,
    client: IClientModel,
  ): boolean {
    const isFormField =
      location === ParameterLocation.body &&
      (requestEncoding === RequestEncoding.formUrlEncoded ||
        requestEncoding === RequestEncoding.multipart);
    const isField = location === ParameterLocation.query || isFormField;
    if (isField && withheldFieldPattern.test(wireName)) {
      return true;
    }
    const name = wireName.toLowerCase().replaceAll('_', '-');
    const isCredential = client.securitySchemes.some(
      ({ apiKeyLocation, apiKeyName }) =>
        apiKeyLocation === location && apiKeyName?.toLowerCase().replaceAll('_', '-') === name,
    );
    return (
      isCredential || (location === ParameterLocation.header && withheldHeaderPattern.test(name))
    );
  }

  /** Writes the inputs as one object, with the fields of the models the body composes. */
  private buildInputSchema(
    method: IMethodModel,
    inputs: readonly IMcpToolInput[],
    definitions: ReadonlyMap<string, IModelDefinition>,
  ): IMcpJsonSchema {
    const { fields, otherTypes } = this.mcpInputSchemaService.collectFields(
      {
        composedModels: method.paramsComposedModels,
        properties: [],
        unmergedTypes: [],
        additionalProperties: null,
        isClosed: false,
      },
      definitions,
    );
    const named = new Set(inputs.map(({ inputName }) => inputName));
    const composed = fields.filter(({ wireName }) => !named.has(wireName));
    const required = [
      ...inputs
        .filter(({ parameter }) => isParameterRequiredInSignature(parameter))
        .map(({ inputName }) => inputName),
      ...composed.filter(({ isRequired }) => isRequired).map(({ wireName }) => wireName),
    ];
    return {
      type: 'object',
      properties: Object.fromEntries([
        ...inputs.map(({ inputName, parameter }) => [
          inputName,
          this.toInputSchema({ inputName, parameter }, definitions),
        ]),
        ...composed.map((field) => [field.wireName, this.toFieldSchema(field, definitions)]),
      ]) as Record<string, IMcpJsonSchema>,
      ...(required.length === 0 ? {} : { required }),
      ...(otherTypes.length === 0
        ? { additionalProperties: false }
        : {
            allOf: otherTypes.map((type) => this.mcpInputSchemaService.toSchema(type, definitions)),
          }),
    };
  }

  /** Writes one input, with what it is and what the API takes when it is left out. */
  private toFieldSchema(
    {
      type,
      description,
      defaultValue,
    }: Pick<IParameterModel, 'defaultValue' | 'description' | 'type'>,
    definitions: ReadonlyMap<string, IModelDefinition>,
  ): IMcpJsonSchema {
    const schema = this.mcpInputSchemaService.describe(
      this.mcpInputSchemaService.toSchema(type, definitions),
      description,
    );
    return defaultValue === null ? schema : { ...schema, default: defaultValue };
  }

  /**
   * Writes one argument. One in the path is never empty, or the request would be that of a shorter path. One whose name
   * is not the API's says which it is, or a model could not know what to put there.
   */
  private toInputSchema(
    { inputName, parameter }: IMcpToolInput,
    definitions: ReadonlyMap<string, IModelDefinition>,
  ): IMcpJsonSchema {
    const { wireName, description } = parameter;
    const texts = [inputName === wireName ? '' : wireName, description ?? ''];
    const field = { ...parameter, description: texts.filter((text) => text !== '').join(': ') };
    const schema = this.toFieldSchema(field, definitions);
    const isPathText = parameter.location === ParameterLocation.path && schema.type === 'string';
    return isPathText ? { ...schema, minLength: Math.max(1, schema.minLength ?? 0) } : schema;
  }

  /** Writes the models that the tools refer to, directly or through others, one line for each, in the SDK's order. */
  private listUsedModels(
    tools: readonly string[],
    models: readonly IModelDefinition[],
    definitions: ReadonlyMap<string, IModelDefinition>,
  ): string[] {
    const lines = new Map<string, string>();
    const names = new Set(tools.flatMap((tool) => this.listReferences(tool)));
    // The loop also reaches the names that are added during it.
    for (const name of names) {
      const definition = definitions.get(name);
      if (definition !== undefined) {
        const schema = JSON.stringify(
          this.mcpInputSchemaService.toModelSchema(definition, definitions),
        );
        lines.set(name, `${JSON.stringify(name)}:${schema}`);
        this.listReferences(schema).forEach((reference) => names.add(reference));
      }
    }
    return models.flatMap(({ name }) => lines.get(name) ?? []);
  }

  private listReferences(json: string): string[] {
    return [...json.matchAll(modelReferencePattern)].map(([, name = '']) => name);
  }
}
