import { type IJsonObject, isJsonArray, isJsonObject, type JsonValue } from '@stainlex/config';

import type { IOperationReach } from '../interfaces/i-operation-reach.js';
import type { ISchemaContext } from '../interfaces/i-schema-context.js';
import { findNullableEntryReference } from './null-schema.constant.js';

/** The pointer of a request body's schema, inline in an operation or in `components/requestBodies`. */
const requestBodySchemaPointer =
  /(?:\/requestBody|^\/components\/requestBodies\/[^/]+)\/content\/[^/]+\/schema$/;

/**
 * Finds the node a local JSON pointer names in the bundled spec.
 *
 * @param root - the bundled spec.
 * @param pointer - a pointer such as `/paths/~1accounts/post`, or a `#/…` reference.
 * @returns the node, or `undefined` when the pointer names nothing.
 */
function findNode(root: IJsonObject, pointer: string): JsonValue | undefined {
  const tokens = pointer
    .replace(/^#/, '')
    .split('/')
    .slice(1)
    .map((token) => token.replaceAll('~1', '/').replaceAll('~0', '~'));
  let node: JsonValue | undefined = root;
  for (const token of tokens) {
    if (isJsonArray(node)) {
      node = node[Number(token)];
    } else {
      node = isJsonObject(node) ? node[token] : undefined;
    }
  }
  return node;
}

/**
 * Finds the model reference of a request body the SDK model spreads: a nullable reference
 * (`anyOf`/`oneOf` of one `$ref` and `null`), whose fields become the params and whose model the
 * body does not reach (`BodyParameterService`; F19, M18 task 1324 fix round 1).
 *
 * @param node - the node.
 * @param pointer - its JSON pointer.
 * @returns the reference; `null` for any other node.
 */
function findSpreadBodyReference(node: IJsonObject, pointer: string): string | null {
  const entries = node.anyOf ?? node.oneOf;
  return requestBodySchemaPointer.test(pointer) && isJsonArray(entries)
    ? findNullableEntryReference(entries.filter((entry) => isJsonObject(entry)))
    : null;
}

/**
 * Walks a node at any depth: records the model each `$ref` names and each copied schema a
 * `deduplicate` entry lists, and queues each local `$ref` to follow. A spread request body
 * (`findSpreadBodyReference`) is walked as its referenced schema's fields, so its model is not
 * reached through it; a model a spread body's fields or any other use name still is.
 *
 * @param node - the node.
 * @param pointer - its JSON pointer.
 * @param lookups - the schema context: the spec, and the lookups from a reference or a copied
 *   schema's pointer to a declared model's name.
 * @param reached - the reached model names and the references still to follow; filled in place.
 */
function walkNode(
  node: JsonValue | undefined,
  pointer: string,
  lookups: ISchemaContext,
  reached: IOperationReach,
): void {
  const copiedModelName = lookups.modelNamesByDuplicatePointer.get(pointer);
  if (copiedModelName !== undefined) {
    reached.names.add(copiedModelName);
  }
  if (isJsonArray(node)) {
    node.forEach((item, index) => {
      walkNode(item, `${pointer}/${String(index)}`, lookups, reached);
    });
    return;
  }
  if (isJsonObject(node)) {
    walkObject(node, pointer, lookups, reached);
  }
}

/**
 * Walks an object node for `walkNode`: a spread request body as its referenced schema, recording
 * the model it names apart (`IOperationReach.spreadNames`); any other object by its `$ref`, queued,
 * and its members.
 *
 * @param node - the object.
 * @param pointer - its JSON pointer.
 * @param lookups - the schema context.
 * @param reached - the walk's state; filled in place.
 */
function walkObject(
  node: IJsonObject,
  pointer: string,
  lookups: ISchemaContext,
  reached: IOperationReach,
): void {
  const spreadReference = findSpreadBodyReference(node, pointer);
  if (spreadReference !== null) {
    const spreadName = lookups.modelNamesByReference.get(spreadReference);
    if (spreadName !== undefined) {
      reached.spreadNames.add(spreadName);
    }
    const target = spreadReference.slice('#'.length);
    walkNode(findNode(lookups.spec.bundledDocument, spreadReference), target, lookups, reached);
    return;
  }
  const reference = node.$ref;
  if (typeof reference === 'string' && reference.startsWith('#/')) {
    reached.pending.push(reference);
  }
  Object.entries(node).forEach(([key, child]) => {
    const token = key.replaceAll('~', '~0').replaceAll('/', '~1');
    walkNode(child, `${pointer}/${token}`, lookups, reached);
  });
}

/**
 * Lists the declared models the bound operations name in the spec, at any depth and through the
 * schemas they reference: each operation's parameters, its path item's parameters, its request
 * body and every response, error responses and a response envelope that `unwrap_response_fields`
 * removes included, and a schema a model's `deduplicate` lists as a copy of it (D113, fix rounds 2
 * and 3: a model a real operation uses stays written in Go, as before D113).
 *
 * @param lookups - the schema context: the spec, and the lookups from a reference or a copied
 *   schema's pointer to a declared model's name.
 * @param operationPointers - each bound method's operation, as `IMethodModel.specPointer` spells it.
 * @returns the reached models' names and the references followed, each a lookup only.
 */
export function listOperationModelNames(
  lookups: ISchemaContext,
  operationPointers: readonly string[],
): IOperationReach {
  const root = lookups.spec.bundledDocument;
  const reached: IOperationReach = {
    names: new Set(),
    pending: [],
    references: new Set(),
    spreadNames: new Set(),
  };
  operationPointers.forEach((pointer) => {
    const pathItemParameters = `${pointer.slice(0, pointer.lastIndexOf('/'))}/parameters`;
    walkNode(findNode(root, pointer), pointer, lookups, reached);
    walkNode(findNode(root, pathItemParameters), pathItemParameters, lookups, reached);
  });
  for (let reference = reached.pending.pop(); reference !== undefined;) {
    if (!reached.references.has(reference)) {
      reached.references.add(reference);
      const modelName = lookups.modelNamesByReference.get(reference);
      if (modelName !== undefined) {
        reached.names.add(modelName);
      }
      walkNode(findNode(root, reference), reference.slice('#'.length), lookups, reached);
    }
    reference = reached.pending.pop();
  }
  return reached;
}
