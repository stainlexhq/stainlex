import { configSchemaModeline, type IMethodConfig, typescriptTarget } from '@stainlex/config';
import { toPropertySnakeName } from '@stainlex/sdk-model';
import type { IYamlComment, YamlEditService } from '@stainlex/source-positions';

import { initRuleIds, modelRuleIdPrefix } from '../constants/init-rule-ids.constant.js';
import type { IAuthGuess } from '../interfaces/i-auth-guess.js';
import type { IGuessedModel } from '../interfaces/i-guessed-model.js';
import type { IGuessedPaginationScheme } from '../interfaces/i-guessed-pagination-scheme.js';
import type { IInitConfig } from '../interfaces/i-init-config.js';
import type { IInitDocument } from '../interfaces/i-init-document.js';
import type { IInitEmitContext } from '../interfaces/i-init-emit-context.js';
import type { IInitEmitInput } from '../interfaces/i-init-emit-input.js';
import type { IInitPaginationFragment } from '../interfaces/i-init-pagination-fragment.js';
import type { IInitPaginationScheme } from '../interfaces/i-init-pagination-scheme.js';
import type { IInitResource } from '../interfaces/i-init-resource.js';
import type { IModelResource } from '../interfaces/i-model-resource.js';
import type { INamedMethod } from '../interfaces/i-named-method.js';
import type { INamedResource } from '../interfaces/i-named-resource.js';
import type { IPaginationFieldGuess } from '../interfaces/i-pagination-field-guess.js';

/** The purpose of the response field that holds the page's items. */
const itemsPurpose = 'items';

/** The models-only resource, and the resource that holds the methods on the client itself (F6, F7). */
const sharedResourceName = '$shared';
const clientResourceName = '$client';

/**
 * Writes the first config `init` proposes (F9), as YAML with a `# init: <rule id>` comment above every
 * guessed block.
 *
 * @remarks
 * - The config is built as an `IInitConfig`, whose keys are picked from `IStainlessConfig`, so every
 *   key written is one the config schema models. It is printed by `YamlEditService.stringify`, the
 *   repo's one YAML writer: two-space indent, no folding, LF.
 * - Two details are stainlex's own choices (F9 note, 2026-11-11): `organization.name` is the `--org`
 *   value or `info.title`, and `targets.typescript.package_name`, which the schema requires, is that
 *   name in kebab-case. No other target gets a `package_name`.
 * - Line 1 is the schema modeline, `# yaml-language-server: $schema=<configSchemaUrl>`, so editors validate and
 *   complete the file with no setup (D182).
 * - Every name-keyed map is an ordered `Map`, in the order of the guesses (`$shared`, `$client`, then
 *   walk order, code-point order elsewhere), so the printed order is the documented one even for an
 *   integer-like name such as `2`.
 * - An assist provider is handed a copy of the finished config, so it can change nothing that is
 *   printed, and its text becomes whole `#` lines only (D13).
 */
export class InitYamlEmitterService {
  /**
   * @param yamlEditService - prints the config and its comments.
   */
  public constructor(private readonly yamlEditService: YamlEditService) {}

  /**
   * Builds and prints the config.
   *
   * @param input - the guesses, and the assist providers to ask for extra comments.
   * @returns the YAML text, its first line the schema modeline. Two runs over the same input give the same bytes, and the assist
   *   providers add comment lines only.
   */
  public emit(input: IInitEmitInput): string {
    const { config, ruleComments } = this.build(input);
    const assistComments = input.assistProviders.flatMap((provider) =>
      provider.suggestComments(structuredClone(config)),
    );
    return `${configSchemaModeline}\n${this.yamlEditService.stringify(config, [...ruleComments, ...assistComments])}`;
  }

  /**
   * Builds the config and its rule comments without printing them.
   *
   * @param input - the guesses; the assist providers are not asked.
   * @returns the config, its blocks in the order F9 lists them, and one `init: <rule id>` comment
   *   per guessed block.
   * @remarks
   * An import (M19 design §4.2 step 3) lays the source's mapped keys over this config and prints it
   * with `YamlEditService.stringify`, so the guessed blocks it keeps print exactly as `emit` prints
   * them, in the shared field order.
   */
  public build(input: IInitEmitInput): IInitDocument {
    const ruleComments: IYamlComment[] = [];
    const config = this.buildConfig(input, ruleComments);
    return { config, ruleComments };
  }

  /** The config, its blocks in the order F9 lists them; `comments` receives one per block. */
  private buildConfig(input: IInitEmitInput, comments: IYamlComment[]): IInitConfig {
    const { auth } = input;
    const context: IInitEmitContext = {
      comments,
      unmatchedMethodPaths: new Set(input.pagination.unmatchedMethodPaths),
    };
    comments.push(
      { segments: ['organization'], text: `init: ${initRuleIds.organization}` },
      { segments: ['edition'], text: `init: ${initRuleIds.edition}` },
      { segments: ['targets'], text: `init: ${initRuleIds.targets}` },
    );
    return {
      organization: { name: input.organizationName },
      edition: auth.editions.topLevel,
      ...this.buildEnvironments(auth, context),
      ...this.buildClientSettings(auth, context),
      targets: this.buildTargets(input),
      ...this.buildPagination(input.pagination.schemes, context),
      resources: this.buildResources(input, context),
      ...this.buildUnspecifiedEndpoints(input, context),
    };
  }

  /** `environments`, left out when the spec lists no server. */
  private buildEnvironments(
    auth: IAuthGuess,
    context: IInitEmitContext,
  ): Pick<IInitConfig, 'environments'> {
    if (auth.environments.size === 0) {
      return {};
    }
    context.comments.push({
      segments: ['environments'],
      text: `init: ${initRuleIds.environments}`,
    });
    for (const name of auth.relativeEnvironments) {
      context.comments.push({
        segments: ['environments', name],
        text: `init: ${initRuleIds.relativeServerUrl} (this URL is relative; make it absolute, for example https://api.example.com)`,
      });
    }
    return { environments: auth.environments };
  }

  /** `client_settings.opts`, left out when there is no option; each option notes where it came from. */
  private buildClientSettings(
    auth: IAuthGuess,
    context: IInitEmitContext,
  ): Pick<IInitConfig, 'client_settings'> {
    if (auth.clientOptions.size === 0) {
      return {};
    }
    context.comments.push({
      segments: ['client_settings'],
      text: `init: ${initRuleIds.clientOptions}`,
    });
    for (const [name, option] of auth.clientOptions) {
      context.comments.push({
        segments: ['client_settings', 'opts', name],
        text: `init: ${
          option.auth === undefined
            ? initRuleIds.serverVariableOption
            : initRuleIds.securitySchemeOption
        }`,
      });
    }
    return { client_settings: { opts: auth.clientOptions } };
  }

  /** Each enabled target with its newest verified edition, if it has one; only TypeScript needs a package name. */
  private buildTargets(input: IInitEmitInput): IInitConfig['targets'] {
    const packageName = toPropertySnakeName(input.organizationName).replaceAll('_', '-');
    const editions = new Map(
      input.auth.editions.byTarget.map(({ target, edition }) => [target, edition]),
    );
    return Object.fromEntries(
      input.auth.targets.map((target) => {
        const edition = editions.get(target);
        return [
          target,
          {
            ...(target === typescriptTarget ? { package_name: packageName } : {}),
            ...(edition === undefined ? {} : { edition }),
          },
        ];
      }),
    );
  }

  /** `pagination` as the list form, left out when no list fits a scheme. */
  private buildPagination(
    schemes: readonly IGuessedPaginationScheme[],
    context: IInitEmitContext,
  ): Pick<IInitConfig, 'pagination'> {
    if (schemes.length === 0) {
      return {};
    }
    context.comments.push({ segments: ['pagination'], text: `init: ${initRuleIds.pagination}` });
    return { pagination: schemes.map((scheme) => this.toPaginationScheme(scheme)) };
  }

  /**
   * One scheme. Item fields sit under the items array's `items.properties`, the only place F13 reads
   * them.
   */
  private toPaginationScheme(scheme: IGuessedPaginationScheme): IInitPaginationScheme {
    const itemFields = scheme.response.filter((field) => field.isItemField);
    return {
      name: scheme.name,
      type: scheme.type,
      request: this.toFragments(scheme.request, []),
      response: this.toFragments(scheme.response, itemFields),
    };
  }

  /** The page-level fields as an ordered property map, the items array carrying the item fields. */
  private toFragments(
    fields: readonly IPaginationFieldGuess[],
    itemFields: readonly IPaginationFieldGuess[],
  ): Map<string, IInitPaginationFragment> {
    return new Map(
      fields
        .filter((field) => !field.isItemField)
        .map((field): [string, IInitPaginationFragment] => [
          field.name,
          field.purpose === itemsPurpose && itemFields.length > 0
            ? {
                ...this.toFragment(field),
                items: {
                  type: 'object',
                  properties: new Map(
                    itemFields.map((itemField): [string, IInitPaginationFragment] => [
                      itemField.name,
                      this.toFragment(itemField),
                    ]),
                  ),
                },
              }
            : this.toFragment(field),
        ]),
    );
  }

  /** One field: its JSON type and its purpose. */
  private toFragment(field: IPaginationFieldGuess): IInitPaginationFragment {
    return {
      type: field.schemaType,
      'x-stainless-pagination-property': { purpose: field.purpose },
    };
  }

  /** `resources`: `$shared`, then `$client`, then the guessed resources, each only when it has content. */
  private buildResources(
    input: IInitEmitInput,
    context: IInitEmitContext,
  ): Map<string, IInitResource> {
    const resources = new Map<string, IInitResource>();
    if (input.models.shared.length > 0) {
      resources.set(sharedResourceName, {
        models: this.buildModels(input.models.shared, ['resources', sharedResourceName], context),
      });
      context.comments.push({
        segments: ['resources', sharedResourceName],
        text: `init: ${initRuleIds.sharedModels}`,
      });
    }
    if (input.methods.topLevelMethods.length > 0) {
      resources.set(clientResourceName, {
        methods: this.buildMethods(
          input.methods.topLevelMethods,
          ['resources', clientResourceName],
          [],
          context,
        ),
      });
      context.comments.push({
        segments: ['resources', clientResourceName],
        text: `init: ${initRuleIds.clientMethods}`,
      });
    }
    for (const resource of input.methods.resources) {
      const modelResource = input.models.resources.find(({ name }) => name === resource.name);
      resources.set(resource.name, this.buildResource(resource, modelResource, [], context));
    }
    return resources;
  }

  /**
   * One resource, with its models, methods and subresources; `parents` are the resource names above it.
   */
  private buildResource(
    resource: INamedResource,
    modelResource: IModelResource | undefined,
    parents: readonly string[],
    context: IInitEmitContext,
  ): IInitResource {
    const names = [...parents, resource.name];
    const configSegments = names.flatMap((name, index) =>
      index === 0 ? ['resources', name] : ['subresources', name],
    );
    context.comments.push({ segments: configSegments, text: `init: ${initRuleIds.resource}` });
    const models = modelResource?.models ?? [];
    const subresources = new Map<string, IInitResource>();
    for (const subresource of resource.subresources) {
      subresources.set(
        subresource.name,
        this.buildResource(
          subresource,
          modelResource?.subresources.find(({ name }) => name === subresource.name),
          names,
          context,
        ),
      );
    }
    return {
      ...(models.length > 0 ? { models: this.buildModels(models, configSegments, context) } : {}),
      ...(resource.methods.length > 0
        ? { methods: this.buildMethods(resource.methods, configSegments, names, context) }
        : {}),
      ...(resource.subresources.length > 0 ? { subresources } : {}),
    };
  }

  /** The models map, each model a schema reference noting the rule that declared it. */
  private buildModels(
    models: readonly IGuessedModel[],
    ownerSegments: readonly string[],
    context: IInitEmitContext,
  ): Map<string, string> {
    for (const model of models) {
      context.comments.push({
        segments: [...ownerSegments, 'models', model.name],
        text: `init: ${modelRuleIdPrefix}${model.source}`,
      });
    }
    return new Map(models.map((model): [string, string] => [model.name, model.reference]));
  }

  /**
   * The methods map. A method is the shorthand `"<verb> <path>"`; one whose list fits no scheme is the
   * object form with `paginated: true`, so F13's pass reports it.
   *
   * @param resourceNames - the resource names down to this one, empty for `$client`; they spell the
   *   dotted path the pagination guess lists unmatched methods by.
   */
  private buildMethods(
    methods: readonly INamedMethod[],
    ownerSegments: readonly string[],
    resourceNames: readonly string[],
    context: IInitEmitContext,
  ): Map<string, string | IMethodConfig> {
    context.comments.push({
      segments: [...ownerSegments, 'methods'],
      text: `init: ${initRuleIds.methods}`,
    });
    return new Map(
      methods.map(({ name, operation }): [string, string | IMethodConfig] => {
        const endpoint = `${operation.method} ${operation.path}`;
        if (!context.unmatchedMethodPaths.has([...resourceNames, name].join('.'))) {
          return [name, endpoint];
        }
        context.comments.push({
          segments: [...ownerSegments, 'methods', name],
          text: `init: ${initRuleIds.unmatchedList}`,
        });
        return [name, { endpoint, paginated: true }];
      }),
    );
  }

  /**
   * `unspecified_endpoints`: the operations whose only response is `default`, which have no success
   * response to type, so binding one would raise `Response/OnlyDefaultResponse` (Error). Listed here,
   * they raise `Endpoint/IsIgnored` (Note); the user can bind one by deleting its line and adding a
   * success response to the spec. Left out when there are none.
   */
  private buildUnspecifiedEndpoints(
    input: IInitEmitInput,
    context: IInitEmitContext,
  ): Pick<IInitConfig, 'unspecified_endpoints'> {
    if (input.unspecifiedOperations.length === 0) {
      return {};
    }
    context.comments.push({
      segments: ['unspecified_endpoints'],
      text: `init: ${initRuleIds.defaultOnlyResponse}`,
    });
    return {
      unspecified_endpoints: input.unspecifiedOperations.map(
        ({ method, path }) => `${method} ${path}`,
      ),
    };
  }
}
