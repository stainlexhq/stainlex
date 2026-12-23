import {
  type IClientModel,
  type IMethodModel,
  type ISdkModel,
  type ISecuritySchemeModel,
  ParameterLocation,
  SecuritySchemeKind,
} from '@stainlex/sdk-model';
import type { IUnwritableShape } from '@stainlex/writer-kit';

import {
  listWrittenMethods,
  listWrittenResources,
  toGoNotYetWrittenShape,
} from '../constants/go-written-scope.constant.js';
import type { IGoOperationSecurity } from '../interfaces/i-go-operation-security.js';

/**
 * Lists the security schemes the Go writer cannot send a credential for (F11, M5c task 458), for
 * `GoUnwritableShapeFinder`.
 *
 * @remarks
 * Without per-endpoint security the writer sends every supplied credential on every request, so
 * two schemes that write one header or query parameter would lose a credential silently. Under it,
 * `WithSecurity` deletes an unselected scheme's header or query parameter, which would delete the
 * selected scheme's too, so the refusal stays under every edition (task 458-P). What the writer sends is the schemes
 * of `GoCredentialOptionService`: a bearer token, an API key in a header or the query, basic
 * credentials and OAuth2 client credentials. A digest scheme and an API key in a cookie are
 * refused: no pinned Go SDK shows one (UNCONFIRMED). So are a scheme that two options of one role
 * supply (the last applied would win, where TypeScript sends the first), and operations that need
 * credentials no option supplies, as TypeScript refuses them (`missingCredentialOption`).
 */
export class GoSecuritySchemeShapeService {
  /**
   * Lists the refusals: each scheme the writer cannot send, in the order the client names them,
   * then the operations whose credentials no option supplies.
   *
   * @param model - the SDK model.
   * @returns the shapes, each naming the reason.
   */
  listSchemeShapes(model: ISdkModel): IUnwritableShape[] {
    const { client } = model;
    const written = new Map<string, string>();
    const schemeShapes = client.securitySchemes.flatMap((scheme) => {
      const reason = this.findRefusalReason(scheme, client, written);
      if (reason !== null) {
        return [this.toShape(scheme.specPointer, `security scheme ${scheme.name}: ${reason}`)];
      }
      written.set(this.toPlacement(scheme), scheme.name);
      return [];
    });
    return [...schemeShapes, ...this.listUnsatisfiedOperationShapes(model)];
  }

  /**
   * Why a scheme is not written, or `null` when it is. `written` holds the placement of every scheme
   * written before it, by the scheme's name.
   */
  private findRefusalReason(
    scheme: ISecuritySchemeModel,
    client: IClientModel,
    written: ReadonlyMap<string, string>,
  ): string | null {
    const kindReason = this.findKindRefusal(scheme);
    if (kindReason !== null) {
      return kindReason;
    }
    const suppliers = this.listDuplicateSuppliers(scheme, client);
    if (suppliers.length > 0) {
      return `options ${suppliers.join(' and ')} both supply it, and the last applied would win`;
    }
    const sharedWith = written.get(this.toPlacement(scheme));
    return sharedWith === undefined
      ? null
      : `it writes the ${this.toPlacement(scheme)} that scheme ${sharedWith} also writes`;
  }

  /** The reason a kind of scheme, or an `x-stainless-auth` key on it, is not written; `null` when it is. */
  private findKindRefusal(scheme: ISecuritySchemeModel): string | null {
    if (scheme.kind === SecuritySchemeKind.digest) {
      return 'a digest scheme';
    }
    if (
      scheme.kind === SecuritySchemeKind.apiKey &&
      scheme.apiKeyLocation === ParameterLocation.cookie
    ) {
      return 'an API key in a cookie';
    }
    return this.isAuthKeyMisplaced(scheme)
      ? 'x-stainless-auth applies to http schemes only (scheme_keyword) and to basic only (disable_base64)'
      : null;
  }

  /**
   * The names of the options that supply a role of a scheme that another option also supplies.
   * TypeScript sends the first bound option and Go the last applied, which depends on option order
   * and on which environment variables are set, and no pin shows either, so a second supplier is
   * refused.
   */
  private listDuplicateSuppliers(scheme: ISecuritySchemeModel, client: IClientModel): string[] {
    const suppliers = client.options.filter(
      ({ securitySchemeName }) => securitySchemeName === scheme.name,
    );
    return suppliers
      .filter((option) =>
        suppliers.some(
          (other) => other !== option && other.credentialRole === option.credentialRole,
        ),
      )
      .map(({ name }) => name);
  }

  /**
   * Whether an `x-stainless-auth` key applies to a kind of scheme it does not, which the writer would
   * drop: `scheme_keyword` on an API key, or `disable_base64` beside anything but basic. Refusing is
   * the P1-safe reading, and UNCONFIRMED: no pin says what Stainless does with either.
   */
  private isAuthKeyMisplaced(scheme: ISecuritySchemeModel): boolean {
    return (
      (scheme.kind === SecuritySchemeKind.apiKey && scheme.authKeyword !== null) ||
      (scheme.kind !== SecuritySchemeKind.basic && scheme.isBase64Disabled)
    );
  }

  /**
   * Where a scheme writes its credential: a bearer token, basic credentials and an OAuth2 token all
   * write the `authorization` header, and an API key the header (compared case-insensitively, as
   * HTTP does) or query parameter it names.
   */
  private toPlacement(scheme: ISecuritySchemeModel): string {
    if (scheme.kind !== SecuritySchemeKind.apiKey) {
      return 'authorization header';
    }
    const name = scheme.apiKeyName ?? '';
    return scheme.apiKeyLocation === ParameterLocation.query
      ? `${name} query parameter`
      : `${name.toLowerCase()} header`;
  }

  /**
   * Lists, as one shape, the written operations whose credentials no option supplies: they need
   * authentication (no alternative is `{}`) and no alternative has every scheme supplied. The writer
   * would send them no credential they accept. An option counts as supplying a scheme when it names
   * it, whatever the scheme's kind except digest, which is not written.
   */
  private listUnsatisfiedOperationShapes(model: ISdkModel): IUnwritableShape[] {
    const { client } = model;
    const supplied = new Set(
      client.options.flatMap(({ securitySchemeName }) => securitySchemeName ?? []),
    );
    const digestNames = new Set<string>();
    for (const { kind, name } of client.securitySchemes) {
      if (kind === SecuritySchemeKind.digest) {
        supplied.delete(name);
        digestNames.add(name);
      }
    }
    const operations = this.listOperationSecurities(model).filter(
      ({ alternatives }) =>
        alternatives.length > 0 &&
        alternatives.every((names) => names.length > 0) &&
        !alternatives.some((names) => names.every((name) => supplied.has(name))),
    );
    const [first] = operations;
    if (first === undefined) {
      return [];
    }
    const examples = operations
      .slice(0, 3)
      .map(
        ({ subject, alternatives }) =>
          `${subject} (one of: ${alternatives.map((names) => names.join(' + ')).join(' | ')})`,
      );
    const unbound = [
      ...new Set(
        operations.flatMap(({ alternatives }) =>
          alternatives.flat().filter((name) => !supplied.has(name) && !digestNames.has(name)),
        ),
      ),
    ];
    const bindHint =
      unbound.length === 0
        ? ''
        : `. Schemes with no option: ${unbound.join(', ')}. Bind a client option to each scheme of one alternative with client_settings.opts.<name>.auth: { security_scheme: <scheme> }`;
    return [
      this.toShape(
        null,
        `client: ${String(operations.length)} operation(s) require credentials that no client option supplies, for example ${examples.join('; ')}${bindHint}`,
        'client_settings.opts',
      ),
    ];
  }

  /** Every written method's effective security, by the method's name. */
  private listOperationSecurities(model: ISdkModel): IGoOperationSecurity[] {
    const toSecurity = (subject: string, method: IMethodModel): IGoOperationSecurity => ({
      subject,
      alternatives: method.securityAlternatives.map((requirements) =>
        requirements.map(({ schemeName }) => schemeName),
      ),
    });
    return [
      ...listWrittenMethods(model.client.methods).map((method) =>
        toSecurity(`client.${method.name}`, method),
      ),
      ...listWrittenResources(model.resources).flatMap((resource) =>
        listWrittenMethods(resource.methods).map((method) =>
          toSecurity(`${resource.resourcePath.join('.')}.${method.name}`, method),
        ),
      ),
    ];
  }

  /** One refusal. */
  private toShape(
    specPointer: string | null,
    description: string,
    configKeyPath: string | null = null,
  ): IUnwritableShape {
    return toGoNotYetWrittenShape(description, specPointer, configKeyPath);
  }
}
