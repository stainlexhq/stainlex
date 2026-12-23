import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import {
  CredentialRole,
  SecuritySchemeKind,
  type IMethodModel,
  type ISdkModel,
  type ISecurityRequirementModel,
  type ISecuritySchemeModel,
} from '@stainlex/sdk-model';

import type { IPostmanAuth } from '../interfaces/i-postman-auth.js';
import type { IPostmanAuthScope } from '../interfaces/i-postman-auth-scope.js';
import type { IPostmanAuthVariable } from '../interfaces/i-postman-auth-variable.js';
import type { IPostmanNamingService } from '../interfaces/i-postman-naming-service.js';
import type { IPostmanMethodEntry } from '../interfaces/i-postman-method-entry.js';
import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import type { IPostmanRequest } from '../interfaces/i-postman-request.js';
import { buildPostmanDiagnostic } from './postman-diagnostic.function.js';
import { listRequestItems } from './postman-request-items.function.js';
import type { PostmanSchemeAuthService } from './postman-scheme-auth.service.js';

/** A `{{name}}` placeholder in an auth parameter's value. */
const placeholderPattern = /\{\{([^{}]+)\}\}/gu;

/** The roles HTTP Basic and digest credentials need. */
const userRoles: readonly CredentialRole[] = [CredentialRole.username, CredentialRole.password];

/**
 * Sets a collection's auth from the SDK's security schemes (F49, design 2 §4.1–§4.2, PC-8, PC-9).
 *
 * @remarks
 * The collection carries the auth of the client's first credential scheme, and a request inherits it unless its
 * method's first security alternative names another scheme or other OAuth2 scopes (its own auth) or none (`noauth`).
 * A scheme a client option supplies is written with the option's variable, which is how the converter's placeholders
 * (`{{apiKey}}`, `{{bearerToken}}`, `{{basicAuthUsername}}`, `{{basicAuthPassword}}`) become the SDK's names. A
 * scheme no option supplies keeps the converter's auth and placeholder, with one `Postman/AuthVariableUnbound` Note
 * per variable; a request whose kept auth is the collection's inherits it. Only names are written: no option value is
 * read, and the process environment never is.
 */
export class PostmanAuthService {
  /**
   * @param modelNamingService - cases an option's name as the SDK does.
   * @param postmanSchemeAuthService - writes one scheme's auth.
   */
  constructor(
    private readonly modelNamingService: IPostmanNamingService,
    private readonly postmanSchemeAuthService: PostmanSchemeAuthService,
  ) {}

  /**
   * Lists one variable per client option that supplies a credential, in option order (PC-8).
   *
   * @param model - the SDK model.
   * @param collection - the collection, whose variable names an auth variable may not take.
   * @returns each option's variable, named by the option camelCased; two that camelCase alike each take the scheme's
   *   name as a suffix; a name still taken (by another auth variable or a collection variable) takes `2`, `3`, … .
   */
  listAuthVariables(model: ISdkModel, collection: IPostmanCollection): IPostmanAuthVariable[] {
    const credentialOptions = model.client.options.flatMap<IPostmanAuthVariable>((option) =>
      option.securitySchemeName === null
        ? []
        : [
            {
              key: this.modelNamingService.toCamelCase(option.name, model.casing),
              optionName: option.name,
              schemeName: option.securitySchemeName,
              role: option.credentialRole,
            },
          ],
    );
    const taken = new Set((collection.variable ?? []).flatMap(({ key }) => key ?? []));
    return credentialOptions.map((variable) => {
      const isShared = credentialOptions.filter(({ key }) => key === variable.key).length > 1;
      const suffix = isShared
        ? this.modelNamingService.toPascalCase(variable.schemeName, model.casing)
        : '';
      const named = `${variable.key}${suffix}`;
      let key = named;
      for (let counter = 2; taken.has(key); counter += 1) {
        key = `${named}${counter}`;
      }
      taken.add(key);
      return { ...variable, key };
    });
  }

  /**
   * Sets the collection's auth and each request's own auth where it differs (PC-9), in place.
   *
   * @param collection - the assembled collection, each request named by its method's dotted path; changed in place.
   * @param methods - the kept methods, which give each request its security.
   * @param model - the SDK model, whose client names the schemes and the options that supply them.
   * @returns one `Postman/AuthVariableUnbound` Note per converter placeholder left with no client option and per
   *   Basic or digest role no option supplies, and one `Postman/AuthKeywordUnsupported` Note per Basic scheme with a
   *   custom keyword that Postman cannot send.
   */
  applyAuth(
    collection: IPostmanCollection,
    methods: readonly IPostmanMethodEntry[],
    model: ISdkModel,
  ): IDiagnostic[] {
    const variables = this.listAuthVariables(model, collection);
    const scope = this.applyCollectionAuth(collection, model, variables);
    const keptConverterAuths =
      scope.collectionScheme === null && scope.collectionAuth !== null
        ? [scope.collectionAuth]
        : [];
    const methodsByPath = new Map(methods.map(({ methodPath, method }) => [methodPath, method]));
    for (const { name = '', request } of listRequestItems(collection.item)) {
      const method = methodsByPath.get(name);
      if (method !== undefined && typeof request !== 'string') {
        keptConverterAuths.push(...this.applyRequestAuth(request, method, scope));
      }
    }
    return [
      ...this.toUnboundNotes(keptConverterAuths),
      ...this.listSchemeNotes(scope.schemes, variables),
    ];
  }

  /**
   * Sets the collection's auth to the client's first credential scheme's, when an option binds one; else the
   * converter's stays.
   *
   * @returns what each request's auth is then set against.
   */
  private applyCollectionAuth(
    collection: IPostmanCollection,
    model: ISdkModel,
    variables: readonly IPostmanAuthVariable[],
  ): IPostmanAuthScope {
    const schemes = model.client.securitySchemes;
    const [collectionScheme = null] = schemes;
    if (collectionScheme !== null) {
      collection.auth = this.postmanSchemeAuthService.toSchemeAuth(
        collectionScheme,
        collectionScheme.rootScopes,
        variables,
      );
    }
    return { collectionAuth: collection.auth ?? null, collectionScheme, schemes, variables };
  }

  /**
   * Sets one request's auth from its method's first security alternative.
   *
   * @returns the converter's auth when it is kept because no option supplies its scheme, else nothing.
   */
  private applyRequestAuth(
    request: IPostmanRequest,
    method: IMethodModel,
    scope: IPostmanAuthScope,
  ): IPostmanAuth[] {
    const [requirement] = method.securityAlternatives[0] ?? [];
    if (requirement === undefined) {
      request.auth = { type: 'noauth' };
      return [];
    }
    if (this.isInherited(requirement, scope.collectionScheme)) {
      delete request.auth;
      return [];
    }
    const scheme = scope.schemes.find(({ name }) => name === requirement.schemeName);
    if (scheme === undefined) {
      return this.keepConverterAuth(request, scope.collectionAuth);
    }
    request.auth = this.postmanSchemeAuthService.toSchemeAuth(
      scheme,
      requirement.scopes,
      scope.variables,
    );
    return [];
  }

  /** Whether a requirement asks for the collection's scheme with the collection's scopes, so the request inherits. */
  private isInherited(
    requirement: ISecurityRequirementModel,
    collectionScheme: ISecuritySchemeModel | null,
  ): boolean {
    return (
      collectionScheme !== null &&
      requirement.schemeName === collectionScheme.name &&
      requirement.scopes.join(' ') === collectionScheme.rootScopes.join(' ')
    );
  }

  /**
   * Keeps the converter's auth of a scheme no option supplies, or removes it when it is the collection's, so the
   * request inherits.
   *
   * @returns the auth kept, or nothing.
   */
  private keepConverterAuth(
    request: IPostmanRequest,
    collectionAuth: IPostmanAuth | null,
  ): IPostmanAuth[] {
    const keptAuth = request.auth ?? null;
    if (keptAuth === null) {
      return [];
    }
    if (collectionAuth !== null && this.isSameAuth(keptAuth, collectionAuth)) {
      delete request.auth;
      return [];
    }
    return [keptAuth];
  }

  /**
   * Whether two auths send the same thing: one type and the same parameter keys and values in order. The converter
   * types the collection's parameters (`type: any`) and not a request's, so the type field is not compared.
   */
  private isSameAuth(first: IPostmanAuth, second: IPostmanAuth): boolean {
    const toPairs = (auth: IPostmanAuth): string =>
      JSON.stringify((auth[auth.type] ?? []).map(({ key, value }) => [key, value]));
    return first.type === second.type && toPairs(first) === toPairs(second);
  }

  /** One Note per distinct placeholder the kept converter auths hold, in the order found. */
  private toUnboundNotes(auths: readonly IPostmanAuth[]): IDiagnostic[] {
    const names = new Set(
      auths.flatMap((auth) =>
        (auth[auth.type] ?? []).flatMap(({ value }) =>
          typeof value === 'string'
            ? [...value.matchAll(placeholderPattern)].map(([, name]) => name ?? '')
            : [],
        ),
      ),
    );
    return [...names].map((name) =>
      this.toNote(
        'Postman/AuthVariableUnbound',
        `The Postman variable {{${name}}} belongs to a security scheme no client option supplies, so it keeps the converter's name and no environment file holds it.`,
        'Bind the scheme to a client option with `auth: { security_scheme: <name> }` in `client_settings.opts`, or set the variable in Postman.',
      ),
    );
  }

  /**
   * The Notes about the bound schemes themselves, in scheme order: a Basic or digest role no option supplies, which
   * the auth leaves out, and a Basic custom keyword with base64 on, which Postman's `basic` cannot send.
   */
  private listSchemeNotes(
    schemes: readonly ISecuritySchemeModel[],
    variables: readonly IPostmanAuthVariable[],
  ): IDiagnostic[] {
    return schemes.flatMap((scheme) => {
      const isUserScheme =
        scheme.kind === SecuritySchemeKind.basic || scheme.kind === SecuritySchemeKind.digest;
      const missingRoles = isUserScheme
        ? userRoles.filter(
            (role) =>
              !variables.some(
                (variable) => variable.schemeName === scheme.name && variable.role === role,
              ),
          )
        : [];
      const notes = missingRoles.map((role) =>
        this.toNote(
          'Postman/AuthVariableUnbound',
          `The ${scheme.name} scheme has no client option for its ${role}, so its Postman auth leaves the ${role} out.`,
          `Add a client option with \`auth: { security_scheme: ${scheme.name}, role: ${role} }\` in \`client_settings.opts\`.`,
        ),
      );
      if (
        scheme.kind === SecuritySchemeKind.basic &&
        scheme.authKeyword !== null &&
        !scheme.isBase64Disabled
      ) {
        notes.push(
          this.toNote(
            'Postman/AuthKeywordUnsupported',
            `The ${scheme.name} scheme sends Basic credentials with the keyword ${scheme.authKeyword}; Postman's basic auth always writes Basic, so the collection sends Basic.`,
            null,
          ),
        );
      }
      return notes;
    });
  }

  /** A Note with no location. */
  private toNote(code: string, message: string, fix: string | null): IDiagnostic {
    return buildPostmanDiagnostic(code, DiagnosticSeverity.note, message, fix);
  }
}
