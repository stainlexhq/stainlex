import type { IDeclarationNode } from '../interfaces/i-declaration-node.js';
import { listNodeFlags } from './declaration-tree.js';
import { toCodeSpan, toInlineText, toLinkTarget } from './markdown-text.js';

/**
 * Prints one row: its name, its type with the link to its model, and what the page says of it, on one line.
 *
 * @param node - the row.
 * @param isInput - whether it is something a caller sends.
 * @param isVariant - whether it is a union's variant.
 * @returns the line, without its bullet.
 */
function printNode(node: IDeclarationNode, isInput: boolean, isVariant: boolean): string {
  const { name, typeText, typeHref, deprecationMessage, description, constraints } = node;
  const { enumValues, shownSchema, status, mediaType, otherMediaTypes, parameterStyle } = node;
  const type = typeText === undefined ? undefined : toCodeSpan(typeText);
  const flags = listNodeFlags(node, isInput, isVariant);
  const details = [
    ...(status === undefined ? [] : [`Status ${toCodeSpan(status)}`]),
    ...(mediaType === undefined
      ? []
      : [
          `Media type ${[mediaType, ...otherMediaTypes].map((text) => toCodeSpan(text)).join(' or ')}`,
        ]),
    ...(deprecationMessage === undefined
      ? []
      : [`Deprecated: ${toInlineText(deprecationMessage)}`]),
    ...(description === undefined ? [] : [toInlineText(description)]),
    ...(parameterStyle === undefined ? [] : [`Written with ${toCodeSpan(parameterStyle)}`]),
    ...(constraints.length === 0
      ? []
      : [`Constraints: ${constraints.map((text) => toCodeSpan(text)).join(', ')}`]),
    ...(enumValues.length === 0
      ? []
      : [`Values: ${enumValues.map((text) => toCodeSpan(text)).join(', ')}`]),
    ...(shownSchema === undefined
      ? []
      : [`The fields of ${toCodeSpan(shownSchema)} are listed above`]),
  ];
  const head = [
    ...(name === undefined ? [] : [`**${toCodeSpan(name)}**`]),
    ...(type === undefined
      ? []
      : [typeHref === undefined ? type : `[${type}](${toLinkTarget(typeHref)})`]),
    ...(flags.length === 0 ? [] : [`(${flags.join(', ')})`]),
  ].join(' ');
  return details.length === 0 ? head : `${head}: ${details.join(' · ')}`;
}

/**
 * Prints a parameter or response tree as a nested list: the rows of the page, one line each.
 *
 * @param nodes - the rows of this level.
 * @param isInput - whether the rows are what a caller sends.
 * @param isVariantList - whether they are a union's variants.
 * @param indent - the spaces before each bullet.
 * @returns the lines.
 */
export function printDeclarationTree(
  nodes: readonly IDeclarationNode[],
  isInput: boolean,
  isVariantList = false,
  indent = '',
): string {
  return nodes
    .flatMap((node) => [
      `${indent}- ${printNode(node, isInput, isVariantList)}`,
      ...(node.children.length === 0
        ? []
        : [printDeclarationTree(node.children, isInput, node.isUnion, `${indent}  `)]),
    ])
    .join('\n');
}
