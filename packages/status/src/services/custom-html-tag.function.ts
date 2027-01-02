import type { Token } from 'parse5';

import { customHtmlRules as rules } from '../constants/custom-html-rules.constant.js';
import { CustomTextFault } from '../enums/custom-text-fault.enum.js';
import type { ICustomTextProblem, ITextPlace } from '../interfaces/i-custom-text-problem.js';
import type { IOpenTag } from '../interfaces/i-open-tag.js';
import { isOwnFileAddress, pageBaseAddress } from './own-file-address.function.js';

/** The faults that are about what an attribute says, and not about its name. */
const valueFaults: ReadonlySet<CustomTextFault> = new Set([
  CustomTextFault.unsafeAddress,
  CustomTextFault.otherHost,
  CustomTextFault.takenId,
]);

/**
 * Finds what is wrong with a tag of the team's own HTML, or with its attributes (F50, D263).
 *
 * @param tag - the tag.
 * @param openTags - the tags around it.
 * @returns the first problem; `null` when there is none.
 */
export function findTagProblem(
  tag: Token.TagToken,
  openTags: readonly IOpenTag[],
): ICustomTextProblem | null {
  const { attrs, location, tagName } = tag;
  const isInDrawing = openTags.some(({ name }) => name === 'svg');
  const isDrawing = isInDrawing || tagName === 'svg';
  const isInWords = openTags.some(({ name }) => rules.wordTags.has(name));
  const tagFault = isInWords ? CustomTextFault.unknownTag : findTagFault(tag, isInDrawing);
  if (tagFault !== null) return toProblem(tagFault, tagName, toTagPlace(location));
  for (const attribute of attrs) {
    const fault =
      findNameFault(tagName, attribute.name, isDrawing) ?? findValueFault(attribute, isDrawing);
    if (fault !== null) {
      const subject = valueFaults.has(fault) ? attribute.value : attribute.name;
      return toProblem(fault, subject, toTagPlace(location, attribute.name));
    }
  }
  return null;
}

/**
 * Says where a tag or one of its attributes stands.
 *
 * @param location - what the tokenizer says of the tag.
 * @param attributeName - the attribute; left out for the tag.
 * @returns the place.
 */
export function toTagPlace(
  location: Token.LocationWithAttributes | null,
  attributeName?: string,
): ITextPlace {
  const place = attributeName === undefined ? undefined : location?.attrs?.[attributeName];
  const { startCol = 1, startLine = 1 } = place ?? location ?? {};
  return { line: startLine, column: startCol };
}

/**
 * Makes a problem.
 *
 * @param fault - what is wrong.
 * @param subject - what it is about.
 * @param place - where; other fields it has are left out.
 * @returns the problem.
 */
export function toProblem(
  fault: CustomTextFault,
  subject: string,
  { column, line }: ITextPlace,
): ICustomTextProblem {
  return { fault, subject, line, column };
}

/** @returns why a tag cannot be there; `null` when it can. */
function findTagFault(
  { selfClosing, tagName }: Token.TagToken,
  isInDrawing: boolean,
): CustomTextFault | null {
  if (isInDrawing ? !rules.drawingTags.has(tagName) : !rules.tags.has(tagName)) {
    return rules.faultsByTag.get(tagName) ?? CustomTextFault.unknownTag;
  }
  // Outside a drawing browsers take no notice of the stroke in `<div/>`, and leave the tag open.
  const isLeftOpen =
    selfClosing && !isInDrawing && tagName !== 'svg' && !rules.voidTags.has(tagName);
  return isLeftOpen ? CustomTextFault.openTag : null;
}

/** @returns why an attribute cannot be there, whatever it says; `null` when it can. */
function findNameFault(tagName: string, name: string, isDrawing: boolean): CustomTextFault | null {
  if (name.startsWith('on')) return CustomTextFault.eventAttribute;
  if (name === 'style') return CustomTextFault.style;
  const isKnown =
    isKnownAnywhere(name) ||
    rules.attributesByTag.get(tagName)?.includes(name) === true ||
    (isDrawing && rules.drawingAttributes.has(name));
  return isKnown ? null : CustomTextFault.unknownAttribute;
}

/** @returns whether an attribute can be on every tag. */
function isKnownAnywhere(name: string): boolean {
  return (
    rules.attributes.has(name) ||
    name.startsWith('aria-') ||
    (name.startsWith('data-') && !name.startsWith(rules.ownAttributePrefix))
  );
}

/** @returns why an attribute cannot say what it says; `null` when it can. */
function findValueFault(
  { name, value }: Token.Attribute,
  isDrawing: boolean,
): CustomTextFault | null {
  if (name === 'id') return rules.ownIdPattern.test(value) ? CustomTextFault.takenId : null;
  if (name === 'href' && !isDrawing) {
    return isSafeTarget(value) ? null : CustomTextFault.unsafeAddress;
  }
  const isLoadable = isDrawing ? isInsideDrawing(name, value) : isOwnPicture(name, value);
  return isLoadable ? null : CustomTextFault.otherHost;
}

/** @returns whether an attribute of a picture leads to no other host; `true` for one that is no address. */
function isOwnPicture(name: string, value: string): boolean {
  return name !== 'src' || isOwnFileAddress(value);
}

/** @returns whether an attribute of a drawing points at nothing but the drawing itself. */
function isInsideDrawing(name: string, value: string): boolean {
  if (name === 'href' || name === 'xlink:href') return value.startsWith('#');
  return !/url\(\s*["']?(?!["'\s#])/i.test(value);
}

/** @returns whether a link opens a page, an email or a telephone. The address is read as a browser reads it. */
function isSafeTarget(address: string): boolean {
  return (
    URL.canParse(address, pageBaseAddress) &&
    rules.linkSchemes.has(new URL(address, pageBaseAddress).protocol)
  );
}
