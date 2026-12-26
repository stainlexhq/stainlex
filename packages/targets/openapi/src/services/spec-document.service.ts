import type { IOpenApiExactNumberModel, IOpenApiPublicationModel } from '@stainlex/sdk-model';
import {
  type Alias,
  Document,
  isNode,
  LineCounter,
  type Node,
  parseDocument,
  Scalar,
  type SchemaOptions,
  type Tags,
  visit,
} from 'yaml';

import { isMergeKey, mergeKeyText } from '../constants/merge-key.constant.js';
import type { SpecLayoutService } from './spec-layout.service.js';

/** The text tag of the YAML core schema, whose own writer quotes a merge key, which makes it text. */
const textTag = 'tag:yaml.org,2002:str';

/** The number tags of the YAML core schema, whose own writer rounds a number a double cannot hold. */
const numberTags: readonly string[] = ['tag:yaml.org,2002:int', 'tag:yaml.org,2002:float'];

/**
 * Makes a document write a merge key plain, so that it still merges, and each number with the digits
 * it was read with, such as `9223372036854775807` or `1.10`, rather than those of the nearest double.
 */
const toExactTags = (tags: Tags): Tags =>
  tags.map((tag) => {
    if (typeof tag !== 'object' || tag.collection !== undefined) {
      return tag;
    }
    const isText = tag.tag === textTag;
    if (!isText && !numberTags.includes(tag.tag)) {
      return tag;
    }
    return {
      ...tag,
      stringify: (item, context, onComment, onChompKeep): string => {
        const mergeText =
          context.implicitKey === true && isMergeKey(item) ? mergeKeyText : undefined;
        return (
          (isText ? mergeText : item.source) ??
          tag.stringify?.(item, context, onComment, onChompKeep) ??
          String(item.value)
        );
      },
    };
  });

/**
 * How every published document is read and built: with the values the spec loader reads, but keeping
 * numbers, and quoting a text that YAML 1.1 readers take for something else.
 */
const documentOptions: SchemaOptions & { uniqueKeys: boolean } = {
  uniqueKeys: false,
  customTags: toExactTags,
  compat: 'yaml-1.1',
};

/**
 * Reads the spec into a document that still holds what plain data loses: comments, key order (a
 * JavaScript object moves `200` before `default`), quoting, and the digits of large numbers (F32).
 *
 * @remarks
 * - An alias is replaced by a copy of what it names, because a change to one of the two places
 *   would otherwise show in the other. The values are the same, and several docs hosts read no
 *   aliases. Only a changed file is read this way; the unchanged copy keeps its anchors.
 * - A JSON spec is put in block style, so its YAML copy reads like YAML. A YAML spec's copy keeps its
 *   layout.
 */
export class SpecDocumentService {
  /**
   * @param specLayoutService - reads the layout a changed copy keeps.
   */
  constructor(private readonly specLayoutService: SpecLayoutService) {}

  /**
   * Reads one publication's spec as it stands before the transforms.
   *
   * @param publication - what the target publishes.
   * @returns the input file's document, or one built from the bundled data when the input is several
   *   files.
   */
  readInput(publication: IOpenApiPublicationModel): Document {
    const { sourceDocument, untransformedDocument, exactNumbers } = publication;
    if (sourceDocument === null) {
      const document = new Document<Node>(null, documentOptions);
      document.contents = this.createNode(document, untransformedDocument, exactNumbers);
      return document;
    }
    const lineCounter = new LineCounter();
    const document = parseDocument(sourceDocument.text, { ...documentOptions, lineCounter });
    if (this.isJson(sourceDocument.text)) {
      this.clearJsonStyle(document);
    } else {
      document.schema.toStringOptions = this.specLayoutService.readLayout(
        document,
        sourceDocument.text,
        lineCounter,
      );
    }
    this.replaceAliases(document);
    return document;
  }

  /**
   * Tells whether a spec's text is JSON, by its content, as its file name need not say (F1).
   *
   * @param text - the spec's text.
   * @returns `true` for JSON text, with or without a byte-order mark.
   */
  isJson(text: string): boolean {
    try {
      JSON.parse(text.replace(/^\uFEFF/, ''));
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Builds a node of a document from plain data.
   *
   * @param document - the document that will hold it.
   * @param value - the data.
   * @param exactNumbers - the spec's numbers a double cannot hold: a number equal to one of them is
   *   written with its digits.
   * @returns the node, with no anchor and no alias.
   */
  createNode(
    document: Document,
    value: unknown,
    exactNumbers: readonly IOpenApiExactNumberModel[],
  ): Node {
    const textsByNumber = new Map(exactNumbers.map(({ value: number, text }) => [number, text]));
    const node = document.createNode(value, { aliasDuplicateObjects: false });
    visit(node, {
      Scalar: (_key, scalar) => {
        const text = typeof scalar.value === 'number' ? textsByNumber.get(scalar.value) : undefined;
        if (text !== undefined) {
          scalar.source = text;
        }
      },
    });
    return node;
  }

  /**
   * Replaces each alias with a copy of the node it names. One pass in document order, so an alias
   * inside an anchored node is already replaced when that node is copied.
   */
  private replaceAliases(document: Document): void {
    const nodesByAnchor = new Map<string, Node>();
    visit(document, {
      Alias: (_key, { source }: Alias) => {
        const clone: unknown = nodesByAnchor.get(source)?.clone();
        const copy = isNode(clone) ? clone : new Scalar(null);
        visit(copy, {
          Value: (_copyKey, node) => {
            delete node.anchor;
          },
        });
        return copy;
      },
      Value: (_key, node) => {
        if (node.anchor !== undefined) {
          nodesByAnchor.set(node.anchor, node);
        }
      },
    });
    visit(document, {
      Value: (_key, node) => {
        delete node.anchor;
      },
    });
  }

  /**
   * Drops the braces and quotes of JSON, so the YAML writer chooses its own. A `<<` keeps its quotes:
   * it is text in JSON, and plain it would merge.
   */
  private clearJsonStyle(document: Document): void {
    visit(document, {
      Collection: (_key, collection) => {
        collection.flow = false;
      },
      Scalar: (_key, scalar) => {
        if (scalar.value !== mergeKeyText) {
          delete scalar.type;
        }
      },
    });
  }
}
