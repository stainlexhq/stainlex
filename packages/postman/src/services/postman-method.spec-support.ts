import {
  type IMethodModel,
  type IResourceModel,
  type ISdkModel,
  type IWebSocketMethodModel,
  PrimitiveKind,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import { loadAcmeFixture } from '../../../artefacts/src/services/acme-fixture.spec-support.js';

const acme = await loadAcmeFixture();
const [acmeResource] = acme.model.resources;
const acmeMethod = acmeResource?.methods[0];
if (acmeResource === undefined || acmeMethod === undefined) {
  throw new Error('the acme fixture lost its first resource');
}
const methodTemplate: IMethodModel = acmeMethod;
const resourceTemplate: IResourceModel = acmeResource;

/**
 * Builds a method on the acme template.
 *
 * @param name - the method's name; its path is `/<name>`.
 * @param overrides - the fields a case changes.
 * @returns the method, a `get` unless a case says otherwise.
 */
export function aMethod(
  name: string,
  overrides: Partial<
    Pick<IMethodModel, 'isDocumented' | 'excludedTargets' | 'httpMethod' | 'path'>
  > = {},
): IMethodModel {
  return {
    ...methodTemplate,
    name,
    path: `/${name}`,
    isDocumented: true,
    excludedTargets: [],
    ...overrides,
  };
}

/**
 * Builds a resource on the acme template, with no methods or sub-resources unless given.
 *
 * @param name - the resource's name.
 * @param overrides - the fields a case changes.
 * @returns the resource.
 */
export function aResource(
  name: string,
  overrides: Partial<
    Pick<
      IResourceModel,
      'methods' | 'subresources' | 'isDocumented' | 'isCustom' | 'webSocketMethod'
    >
  > = {},
): IResourceModel {
  return {
    ...resourceTemplate,
    name,
    methods: [],
    subresources: [],
    webSocketMethod: null,
    isDocumented: true,
    isCustom: false,
    excludedTargets: [],
    ...overrides,
  };
}

/**
 * Builds a WebSocket method.
 *
 * @param name - the method's name.
 * @returns the method, with string events.
 */
export function aWebSocketMethod(name: string): IWebSocketMethodModel {
  const event = {
    kind: TypeReferenceKind.primitive,
    primitive: PrimitiveKind.string,
    format: null,
    constraints: null,
    isNullable: false,
    isRecursionCut: false,
  } as const;
  return {
    name,
    path: `/${name}`,
    clientEvent: event,
    serverEvent: event,
    clientDiscriminator: 'type',
    serverDiscriminator: 'type',
    query: null,
    description: null,
    summary: null,
    excludedTargets: [],
    cli: { isEnabled: true },
    configKeyPath: `resources.pets.websocket.${name}`,
    securityAlternatives: [],
  };
}

/**
 * Builds a model of the given resources and client methods on the acme model.
 *
 * @param resources - the resource tree.
 * @param clientMethods - the methods on the client.
 * @returns the model.
 */
export function aModel(
  resources: readonly IResourceModel[],
  clientMethods: readonly IMethodModel[] = [],
): ISdkModel {
  return { ...acme.model, resources, client: { ...acme.model.client, methods: clientMethods } };
}
