import { readFileSync } from 'node:fs';

import type { ErrorObject, SchemaObject, ValidateFunction } from 'ajv';
import { resolveCommonJsDefault } from '@stainlex/monitor';
import Ajv04Import from 'ajv-draft-04';

import { postmanCollectionSchemaPath } from '../constants/postman-collection-schema-path.constant.js';
import { PostmanCollectionFileInvalidException } from '../exceptions/postman-collection-file-invalid.exception.js';
import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';

/**
 * Ajv for draft-04, which Postman's v2.1 schema is written in. ajv-draft-04 is CommonJS with `module.exports = Ajv`:
 * under `NodeNext` its default import is typed as the module (the class is `.default`), under the root project's
 * `Bundler` resolution as the class, so it is read through `resolveCommonJsDefault` as Ajv's other CommonJS modules are.
 */
const Ajv04 = resolveCommonJsDefault(Ajv04Import);

/**
 * Checks a collection file against the vendored Postman collection v2.1 schema (D160): push's file check and the
 * golden specs' check of what `generate` writes.
 *
 * @remarks
 * The schema is read and compiled on first use, once per instance. Ajv stops at the first error, so a 2 MB collection
 * is not walked in full to name one fault. Formats are not validated: the schema declares none.
 */
export class PostmanCollectionSchemaService {
  private validator: ValidateFunction<IPostmanCollection> | null = null;

  /**
   * Parses a collection file and validates it.
   *
   * @param text - the file's text.
   * @returns the parsed collection.
   * @throws PostmanCollectionFileInvalidException `Postman/CollectionFileInvalid` when the text is not JSON or breaks
   *   the schema; the message names the first error's JSON Pointer and never the value found there. Where the
   *   schema has `oneOf` (an item is a folder or a request), the pointer is real but the reason may come from the
   *   first branch Ajv tried, not the one the author meant.
   */
  requireValidCollection(text: string): IPostmanCollection {
    const validate = this.compile();
    const document = this.parse(text);
    if (validate(document)) {
      return document;
    }
    const [firstError] = validate.errors ?? [];
    throw new PostmanCollectionFileInvalidException(
      firstError?.instancePath ?? '',
      this.describe(firstError),
    );
  }

  private compile(): ValidateFunction<IPostmanCollection> {
    if (this.validator === null) {
      const ajv = new Ajv04({ strict: false });
      // The cast is the one the vendored file needs: `JSON.parse` is untyped and the file is Postman's own draft-04
      // schema, which no TypeScript type of ours describes.
      const schema = JSON.parse(readFileSync(postmanCollectionSchemaPath, 'utf8')) as SchemaObject;
      this.validator = ajv.compile<IPostmanCollection>(schema);
    }
    return this.validator;
  }

  /** Parses the text; a `SyntaxError`'s own message can quote the file, so only a fixed reason is raised. */
  private parse(text: string): unknown {
    try {
      const parsed: unknown = JSON.parse(text);
      return parsed;
    } catch {
      throw new PostmanCollectionFileInvalidException('', 'the file is not valid JSON');
    }
  }

  /** Ajv's message for the error: it names the rule or the property, never the value. */
  private describe(error: ErrorObject | undefined): string {
    return error?.message ?? 'it does not match the schema';
  }
}
