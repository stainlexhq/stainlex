import { type IJsonObject, isJsonArray, isJsonObject, type JsonValue } from '@stainlex/config';

/** The extension that lets Speakeasy read another vendor's extension as its own (from Speakeasy §2). */
const rewriteExtension = 'x-speakeasy-extension-rewrite';
/** The extensions this service reshapes for the rules. */
const globalsExtension = 'x-speakeasy-globals';
const serverIdExtension = 'x-speakeasy-server-id';
const refKey = '$ref';
const parameterRefPrefix = '#/components/parameters/';

/**
 * Readies a spec's data for the Speakeasy annotation rules, in memory (M19 plan task 1520): the spec
 * is read, never edited.
 *
 * @remarks
 * - `x-speakeasy-extension-rewrite` maps a Speakeasy extension name to the foreign one the spec holds
 *   (`x-speakeasy-enums: x-enum-varnames`); wherever the foreign name is, a copy under the Speakeasy
 *   name is added unless the Speakeasy name is already there. UNCONFIRMED: the docs show only the
 *   one example, read here as Speakeasy name first.
 * - `x-speakeasy-globals` parameters that are local `$ref`s to `components.parameters` are replaced by
 *   the parameter, since a rule sees only its extension's value.
 * - `x-speakeasy-server-id` on a server becomes `{ id, url }`, for the same reason.
 */
export class SpeakeasySpecPrepareService {
  /**
   * Prepares the spec data.
   *
   * @param document - the bundled spec data.
   * @returns a prepared copy; the input is not changed.
   */
  public prepare(document: IJsonObject): IJsonObject {
    const rewrites = this.listRewrites(document);
    const rewritten = this.rewriteNode(document, rewrites);
    return isJsonObject(rewritten) ? this.reshape(rewritten) : document;
  }

  /** The rewrite map: Speakeasy name to foreign name. */
  private listRewrites(document: IJsonObject): ReadonlyMap<string, string> {
    const map = document[rewriteExtension];
    return new Map(
      Object.entries(isJsonObject(map) ? map : {}).flatMap(([speakeasyName, foreignName]) =>
        typeof foreignName === 'string' ? [[speakeasyName, foreignName] as const] : [],
      ),
    );
  }

  /** A copy of the value in which each foreign extension also appears under its Speakeasy name. */
  private rewriteNode(value: JsonValue, rewrites: ReadonlyMap<string, string>): JsonValue {
    if (isJsonArray(value)) {
      return value.map((item) => this.rewriteNode(item, rewrites));
    }
    if (!isJsonObject(value)) {
      return value;
    }
    const children = Object.entries(value).map(
      ([key, child]) => [key, this.rewriteNode(child, rewrites)] as const,
    );
    const twins = [...rewrites].flatMap(([speakeasyName, foreignName]) => {
      const foreign = children.find(([key]) => key === foreignName);
      const isTaken = children.some(([key]) => key === speakeasyName);
      return foreign === undefined || isTaken ? [] : [[speakeasyName, foreign[1]] as const];
    });
    return Object.fromEntries([...children, ...twins]);
  }

  /** Inlines the globals' parameter refs and gives each server id its URL. */
  private reshape(document: IJsonObject): IJsonObject {
    const components = isJsonObject(document.components) ? document.components : {};
    const parameters = isJsonObject(components.parameters) ? components.parameters : {};
    const globals = document[globalsExtension];
    const servers = isJsonArray(document.servers) ? document.servers : null;
    return {
      ...document,
      ...(isJsonObject(globals) && isJsonArray(globals.parameters)
        ? {
            [globalsExtension]: {
              ...globals,
              parameters: globals.parameters.map((parameter) =>
                this.inlineParameter(parameter, parameters),
              ),
            },
          }
        : {}),
      ...(servers === null
        ? {}
        : { servers: servers.map((server) => this.attachServerUrl(server)) }),
    };
  }

  /** A `$ref` to a component parameter as the parameter; anything else as it is. */
  private inlineParameter(parameter: JsonValue, parameters: IJsonObject): JsonValue {
    const reference = isJsonObject(parameter) ? parameter[refKey] : undefined;
    if (typeof reference !== 'string' || !reference.startsWith(parameterRefPrefix)) {
      return parameter;
    }
    return parameters[reference.slice(parameterRefPrefix.length)] ?? parameter;
  }

  /** A server's `x-speakeasy-server-id` as `{ id, url }`. */
  private attachServerUrl(server: JsonValue): JsonValue {
    if (!isJsonObject(server) || typeof server[serverIdExtension] !== 'string') {
      return server;
    }
    return {
      ...server,
      [serverIdExtension]: { id: server[serverIdExtension], url: server.url ?? null },
    };
  }
}
