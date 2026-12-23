import type { JsonValue } from '@stainlex/config';
import type { IEnvironmentModel, ISdkModel } from '@stainlex/sdk-model';

import {
  postmanBaseUrlVariable,
  postmanDefaultEnvironmentName,
} from '../constants/postman-environment.constant.js';
import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import type { IPostmanEnvironment } from '../interfaces/i-postman-environment.js';
import type { IPostmanEnvironmentValue } from '../interfaces/i-postman-environment-value.js';
import type { IPostmanVariable } from '../interfaces/i-postman-variable.js';
import type { PostmanAuthService } from './postman-auth.service.js';
import type { PostmanIdentityService } from './postman-identity.service.js';

/** An F10 URL template variable, `{name}`, that is not already a Postman `{{name}}`. */
const urlTemplateVariablePattern = /(?<!\{)\{([^{}]+)\}(?!\})/gu;

/**
 * Builds the Postman environment files of a collection (F49, design 2 §4.3, PC-10).
 *
 * @remarks
 * One environment per SDK environment, in model order, so Postman's environment switch mirrors the SDK's
 * `environment` option; with none, one named `default` from the spec's first server URL (the converter's `baseUrl`).
 * Each holds `baseUrl`, the server variables the converter made collection variables, then every auth variable,
 * written empty and `secret`. No credential value is read: not an option's default or example, and never the process
 * environment.
 */
export class PostmanEnvironmentService {
  /**
   * @param postmanAuthService - names the auth variables.
   * @param postmanIdentityService - derives each environment's stable ID.
   */
  constructor(
    private readonly postmanAuthService: PostmanAuthService,
    private readonly postmanIdentityService: PostmanIdentityService,
  ) {}

  /**
   * Builds one environment per SDK environment.
   *
   * @param collection - the collection, whose name keys the environment IDs and whose variables hold the spec's first
   *   server URL and its server variables.
   * @param model - the SDK model, whose client names the environments and the credential options.
   * @returns the environments, in model order; one named `default` when the SDK declares none. An environment's
   *   `{var}` URL templates (F10) are written as Postman's `{{var}}`, whether or not a variable of that name exists, so
   *   an unset one shows as unresolved in Postman. Its `id` is the UUID v5 of `<info.name>/<environment name>`, since
   *   Postman's environments are workspace-wide and two APIs may both have a `production`.
   */
  buildEnvironments(collection: IPostmanCollection, model: ISdkModel): IPostmanEnvironment[] {
    const collectionVariables = collection.variable ?? [];
    const serverValues = collectionVariables
      .filter(({ key }) => key !== undefined && key !== postmanBaseUrlVariable)
      .map(({ key = '', value }) => this.toValue(key, this.toText(value)));
    const authValues = this.postmanAuthService
      .listAuthVariables(model, collection)
      .map<IPostmanEnvironmentValue>(({ key }) => ({
        key,
        value: '',
        type: 'secret',
        enabled: true,
      }));
    const environments: readonly IEnvironmentModel[] =
      model.client.environments.length > 0
        ? model.client.environments
        : [this.toDefaultEnvironment(collectionVariables)];
    return environments.map(({ name, baseUrl }) => ({
      id: this.postmanIdentityService.deriveId('environment', `${collection.info.name}/${name}`),
      name,
      values: [
        this.toValue(postmanBaseUrlVariable, baseUrl.replace(urlTemplateVariablePattern, '{{$1}}')),
        ...serverValues,
        ...authValues,
      ],
      _postman_variable_scope: 'environment',
    }));
  }

  /** The environment named `default`, at the converter's `baseUrl`: the spec's first server URL. */
  private toDefaultEnvironment(
    collectionVariables: readonly IPostmanVariable[],
  ): IEnvironmentModel {
    const firstServerUrl = collectionVariables.find(
      ({ key }) => key === postmanBaseUrlVariable,
    )?.value;
    return {
      name: postmanDefaultEnvironmentName,
      baseUrl: this.toText(firstServerUrl),
    };
  }

  /** A collection variable's value as text: a string as it is, another JSON value as its JSON, none as empty. */
  private toText(value: JsonValue | undefined): string {
    if (value === undefined || value === null) {
      return '';
    }
    return typeof value === 'string' ? value : JSON.stringify(value);
  }

  /** A configuration value: not a secret, so written as it is. */
  private toValue(key: string, value: string): IPostmanEnvironmentValue {
    return { key, value, type: 'default', enabled: true };
  }
}
