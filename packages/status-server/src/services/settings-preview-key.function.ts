import { isColourText, type PageFields, PageTheme } from '@stainlex/status';

import { settingsLimits } from '../constants/settings-limits.constant.js';
import type { IPreviewFields } from '../interfaces/i-preview-fields.js';

/**
 * Writes settings that are not saved into the address of their preview. So the server keeps nothing between two requests, and
 * a preview works with several servers and on Workers.
 *
 * @param fields - the settings.
 * @param customTextKey - where the team's own CSS and HTML are, see {@link IPreviewFields}.
 * @returns the last part of the address.
 */
export function toPreviewKey(fields: PageFields, customTextKey: string | null): string {
  const {
    name,
    headline,
    timeZone,
    theme,
    accentColour,
    logoKey,
    darkLogoKey,
    isNameInLogo,
    isPoweredByHidden,
    links,
  } = fields;
  const preview: IPreviewFields = {
    ...{
      name,
      headline,
      timeZone,
      theme,
      accentColour,
      logoKey,
      darkLogoKey,
      isNameInLogo,
      isPoweredByHidden,
    },
    linkLabels: links.map(({ label }) => label),
    customTextKey,
  };
  const bytes = new TextEncoder().encode(JSON.stringify(preview));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

/**
 * Reads the settings back. The address is the caller's text, so every value is checked again.
 *
 * @param key - the last part of the address.
 * @returns the settings; `null` when {@link toPreviewKey} did not write them. Whoever reads the images checks their keys.
 */
export function readPreviewKey(key: string): IPreviewFields | null {
  try {
    const text = atob(key.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(text, (character) => character.charCodeAt(0));
    const fields: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return isPreviewFields(fields) ? fields : null;
  } catch {
    return null;
  }
}

/** @returns whether a value is what {@link toPreviewKey} writes; throws for a time zone nobody knows. */
function isPreviewFields(value: unknown): value is IPreviewFields {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const fields = new Map<string, unknown>(Object.entries(value));
  const [name, timeZone] = [fields.get('name'), fields.get('timeZone')];
  if (typeof name !== 'string' || typeof timeZone !== 'string') {
    return false;
  }
  new Intl.DateTimeFormat('en', { timeZone });
  return (
    ['headline', 'logoKey', 'darkLogoKey', 'customTextKey'].every((key) =>
      isTextOrNull(fields.get(key)),
    ) &&
    isLook(fields) &&
    isLabelList(fields.get('linkLabels'))
  );
}

/** @returns whether the theme, the accent colour and the two switches are what the settings can hold. */
function isLook(fields: ReadonlyMap<string, unknown>): boolean {
  return (
    ['isNameInLogo', 'isPoweredByHidden'].every((key) => typeof fields.get(key) === 'boolean') &&
    isColourOrNull(fields.get('accentColour')) &&
    Object.values<unknown>(PageTheme).includes(fields.get('theme'))
  );
}

function isTextOrNull(value: unknown): boolean {
  return value === null || typeof value === 'string';
}

function isColourOrNull(value: unknown): boolean {
  return value === null || (typeof value === 'string' && isColourText(value));
}

function isLabelList(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length <= settingsLimits.links &&
    value.every((label) => typeof label === 'string')
  );
}
