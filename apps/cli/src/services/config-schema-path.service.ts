import type { KeyPathService } from '@stainlex/config';
import type { SchemaObject } from 'ajv';

/** The wildcard token for one name of a user-defined map, as the wiki's key patterns write it. */
const anyNameToken = '*';

/** A sequence-item token: the pattern form `[]`, or an index `[n]`, either of which means "each item". */
const sequenceItemTokenPattern = /^\[\d*\]$/;

/** Where a local `$ref` points: one definition under the root's `$defs`. */
const definitionReferencePrefix = '#/$defs/';

/** The combinators whose members are searched, in order, for a key the node itself does not hold. */
const combinatorKeys: readonly string[] = ['anyOf', 'oneOf', 'allOf'];

/**
 * Narrows a schema value to an object node.
 *
 * @param value - any value read out of a schema.
 * @returns whether it is a non-array object.
 */
function isSchemaObject(value: unknown): value is SchemaObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Finds the part of the bundled config schema that describes one key path (M11 task 846), for `stainlex explain
 * <key>`.
 *
 * @remarks
 * - A name follows `properties`, and falls back to `additionalProperties` when that is a schema, so a concrete map
 *   entry (`resources.pets`) reads as `resources.*`; `*` follows `additionalProperties`; `[]` or `[n]` follows
 *   `items`.
 * - A node's `anyOf`, `oneOf` and `allOf` members are searched in order when the node itself does not hold the key.
 * - A `$ref` to `#/$defs/<name>` is followed on the way down.
 * - A subtree that still holds a `$ref` carries the root's `$defs`, so it compiles on its own.
 * - Tokens come from `KeyPathService.parse`, the same reading every config finding uses.
 */
export class ConfigSchemaPathService {
  /**
   * @param keyPathService - reads a key path into tokens.
   */
  constructor(private readonly keyPathService: KeyPathService) {}

  /**
   * Finds the schema node that describes a key path.
   *
   * @param schema - the root config schema.
   * @param keyPath - the key, for example `resources.*.methods` or `pagination[].name`.
   * @returns the node, with the root's `$defs` when it holds a `$ref`; `null` when the schema describes no such key.
   */
  resolveSubtree(schema: SchemaObject, keyPath: string): SchemaObject | null {
    let node: SchemaObject | null = schema;
    for (const token of this.toTokens(keyPath)) {
      if (node === null) {
        return null;
      }
      node = this.findChild(schema, node, token);
    }
    if (node === null) {
      return null;
    }
    const definitions: unknown = schema.$defs;
    return JSON.stringify(node).includes('"$ref"') ? { ...node, $defs: definitions } : node;
  }

  /**
   * Reads the description the schema gives a key path.
   *
   * @param schema - the root config schema.
   * @param keyPath - the key.
   * @returns the node's own `description`, else the description of the definition its `$ref` names; `null` when
   *   the key is not described or has no description.
   */
  resolveDescription(schema: SchemaObject, keyPath: string): string | null {
    const subtree = this.resolveSubtree(schema, keyPath);
    if (subtree === null) {
      return null;
    }
    const ownDescription: unknown = subtree.description;
    const referencedDescription: unknown = this.dereference(schema, subtree).description;
    const description = ownDescription ?? referencedDescription;
    return typeof description === 'string' ? description : null;
  }

  /**
   * Reads a key path into tokens; `[]`, which `KeyPathService.parse` reads only as an index, is read as index `0`,
   * since every item of a sequence has the same schema.
   */
  private toTokens(keyPath: string): readonly string[] {
    return this.keyPathService.parse(keyPath.replaceAll('[]', '[0]'));
  }

  /**
   * Finds the child of a node for one token: in the node itself, else in its combinator members, in order.
   */
  private findChild(root: SchemaObject, node: SchemaObject, token: string): SchemaObject | null {
    const resolved = this.dereference(root, node);
    const direct = this.findDirectChild(resolved, token);
    if (direct !== null) {
      return direct;
    }
    for (const member of this.listCombinatorMembers(resolved)) {
      const found = this.findChild(root, member, token);
      if (found !== null) {
        return found;
      }
    }
    return null;
  }

  /**
   * The child a node itself holds for one token: an item schema, a property, or the map's value schema.
   */
  private findDirectChild(node: SchemaObject, token: string): SchemaObject | null {
    const items: unknown = node.items;
    const properties: unknown = node.properties;
    const additionalProperties: unknown = node.additionalProperties;
    const mapValue = isSchemaObject(additionalProperties) ? additionalProperties : null;
    if (sequenceItemTokenPattern.test(token)) {
      return isSchemaObject(items) ? items : null;
    }
    if (token === anyNameToken) {
      return mapValue;
    }
    const property: unknown =
      isSchemaObject(properties) && Object.hasOwn(properties, token)
        ? properties[token]
        : undefined;
    return isSchemaObject(property) ? property : mapValue;
  }

  /**
   * Every schema member of a node's `anyOf`, `oneOf` and `allOf`, in that order.
   */
  private listCombinatorMembers(node: SchemaObject): readonly SchemaObject[] {
    return combinatorKeys.flatMap((key) => {
      const members: unknown = node[key];
      return Array.isArray(members) ? members.filter(isSchemaObject) : [];
    });
  }

  /**
   * The definition a node's local `$ref` names, or the node itself when it has none (or names nothing).
   */
  private dereference(root: SchemaObject, node: SchemaObject): SchemaObject {
    const reference: unknown = node.$ref;
    if (typeof reference !== 'string' || !reference.startsWith(definitionReferencePrefix)) {
      return node;
    }
    const definitions: unknown = root.$defs;
    const definition: unknown = isSchemaObject(definitions)
      ? definitions[reference.slice(definitionReferencePrefix.length)]
      : undefined;
    return isSchemaObject(definition) ? definition : node;
  }
}
