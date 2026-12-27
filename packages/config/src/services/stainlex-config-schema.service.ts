import type { SchemaObject } from 'ajv';

import { configSchemaUrl } from '../constants/config-schema-url.constant.js';
import type { IStainlexConfigSchemaNode } from '../interfaces/i-stainlex-config-schema-node.js';
import type { IStainlexKeySet } from '../interfaces/i-stainlex-key-set.js';
import type { KeyPathService } from './key-path.service.js';

const anyNameToken = '*';
const anyIndexToken = '[]';
const definitionsReferencePrefix = '#/$defs/';

/**
 * Composes the stainlex key fragments onto the Stainless config schema, giving the schema of `stainlex.yml`.
 *
 * @remarks
 * The Stainless schema stays untouched: it is reconciled against Stainless's capture (D16), so the
 * composition works on a clone. Like it, the result tightens and never closes (`additionalProperties`
 * stays true), so one schema validates every config ever written.
 */
export class StainlexConfigSchemaService {
  /**
   * @param stainlessSchema - the Stainless config schema, which is not modified.
   * @param keySets - the features' stainlex-only keys, composed in order.
   * @param keyPathService - splits key patterns into tokens.
   */
  constructor(
    private readonly stainlessSchema: SchemaObject,
    private readonly keySets: readonly IStainlexKeySet[],
    private readonly keyPathService: KeyPathService,
  ) {}

  /**
   * Builds the `stainlex.yml` schema.
   *
   * @returns a clone of the Stainless schema with every key fragment placed at its path, carrying the
   *   stainlex `$id` and `title`.
   * @remarks
   * Keys are placed parents first (fewest path tokens first, registration order within a depth), and each
   * fragment is cloned, so the result never depends on registration order and a feature's constant is never mutated.
   * A path through a map `*` lands in `additionalProperties` and one through an item `[]` in `items`.
   * A path through a `$ref` into `$defs` (the recursive `resource`) is placed in the definition, so it
   * applies to sub-resources too, as the key-ownership patterns do.
   */
  compose(): IStainlexConfigSchemaNode {
    const schema: IStainlexConfigSchemaNode = {
      ...structuredClone(this.stainlessSchema),
      $id: configSchemaUrl,
      title: 'stainlex.yml',
    };
    const keys = this.keySets
      .flatMap((keySet) => keySet.keys)
      .map((key) => ({ ...key, depth: this.keyPathService.toPatternTokens(key.keyPattern).length }))
      .sort((left, right) => left.depth - right.depth);
    for (const { keyPattern, schema: fragment } of keys) {
      this.place(schema, keyPattern, structuredClone(fragment));
    }
    return schema;
  }

  private place(root: IStainlexConfigSchemaNode, keyPattern: string, fragment: SchemaObject): void {
    const tokens = this.keyPathService.toPatternTokens(keyPattern);
    let node = root;
    for (const [position, token] of tokens.slice(0, -1).entries()) {
      node = this.descend(root, node, token, tokens[position + 1] ?? '');
    }
    this.assign(this.resolveReference(root, node), tokens.at(-1) ?? '', fragment);
  }

  /** Steps into one token of a path, creating an open container when the schema has none there yet. */
  private descend(
    root: IStainlexConfigSchemaNode,
    from: IStainlexConfigSchemaNode,
    token: string,
    next: string,
  ): IStainlexConfigSchemaNode {
    const node = this.resolveReference(root, from);
    const container: IStainlexConfigSchemaNode =
      next === anyIndexToken ? { type: 'array' } : { type: 'object', additionalProperties: true };
    if (token === anyIndexToken) {
      node.items ??= container;
      return node.items;
    }
    if (token === anyNameToken) {
      if (typeof node.additionalProperties !== 'object') {
        node.additionalProperties = container;
      }
      return node.additionalProperties;
    }
    node.properties ??= {};
    node.properties[token] ??= container;
    return node.properties[token];
  }

  private assign(node: IStainlexConfigSchemaNode, token: string, fragment: SchemaObject): void {
    if (token === anyIndexToken) {
      node.items = fragment;
    } else if (token === anyNameToken) {
      node.additionalProperties = fragment;
    } else {
      node.properties ??= {};
      node.properties[token] = fragment;
    }
  }

  private resolveReference(
    root: IStainlexConfigSchemaNode,
    node: IStainlexConfigSchemaNode,
  ): IStainlexConfigSchemaNode {
    if (typeof node.$ref === 'string' && node.$ref.startsWith(definitionsReferencePrefix)) {
      return root.$defs?.[node.$ref.slice(definitionsReferencePrefix.length)] ?? node;
    }
    return node;
  }
}
