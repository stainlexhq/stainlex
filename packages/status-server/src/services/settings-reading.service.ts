import {
  CustomHtmlService,
  CustomStyleService,
  CustomTextFault,
  type ICustomTextProblem,
  isColourText,
  isSafeLink,
  measureAccentContrast,
  type PageFields,
  PageTheme,
  resolveReadableAccent,
} from '@stainlex/status';

import { customTextFields } from '../constants/custom-text-fields.constant.js';
import { imageSlots } from '../constants/image-slots.constant.js';
import { settingsLimits } from '../constants/settings-limits.constant.js';
import { settingsWords } from '../constants/settings-words.constant.js';
import type { ImageKeys } from '../interfaces/i-image-slot.js';
import type {
  ISettingsReading,
  ISettingsScreenTools,
  ISettingsView,
} from '../interfaces/i-settings-screen.js';
import { ImageUploadService } from './image-upload.service.js';
import { readOptionalText, readText } from './sent-form.function.js';
import { listTimeZones } from './time-zones.function.js';

const { custom: customWords, errors: words } = settingsWords;

/** The button that takes the nearest shade that can be read. Like the preview, it saves nothing. */
export const nearestColourButtonName = 'takeNearestColour';

/** What is wrong, by the name of the field, while a form is read. */
type Errors = Map<string, string>;

/** Reads the sent form of the settings, its images included, and says what does not fit (F50, SP-150 to SP-162). */
export class SettingsReadingService {
  private readonly styles = new CustomStyleService();
  private readonly htmls = new CustomHtmlService();
  private readonly uploads: ImageUploadService;

  /** @param tools - what the screen works with. */
  constructor(private readonly tools: ISettingsScreenTools) {
    this.uploads = new ImageUploadService(tools.images, tools.reportFailure);
  }

  /**
   * Reads the form.
   *
   * @param form - the form.
   * @param view - what is saved now.
   * @returns what was sent, and what is wrong with it. New images are stored already, and nothing names them yet.
   */
  async readForm(form: FormData, view: ISettingsView): Promise<ISettingsReading> {
    const errors: Errors = new Map();
    const theme = Object.entries(PageTheme).find(([name]) => name === readText(form, 'theme'))?.[1];
    const images = await this.readImages(form, errors);
    const hasLogo = images.logoKey !== null || images.darkLogoKey !== null;
    const fields: PageFields = {
      name: readText(form, 'name'),
      headline: readOptionalText(form, 'headline'),
      description: readOptionalText(form, 'description'),
      links: readLinks(form),
      // The screen of the list sets it.
      linkedPagesTitle: view.fields.linkedPagesTitle,
      timeZone: readText(form, 'timeZone'),
      isHiddenFromSearch: form.has('isHiddenFromSearch'),
      theme: theme ?? view.fields.theme,
      accentColour: readAccent(form, theme ?? view.fields.theme),
      isNameInLogo: hasLogo && form.has('isNameInLogo'),
      isPoweredByHidden: form.has('isPoweredByHidden'),
      customCss: readCode(form, 'customCss'),
      customHeaderHtml: readCode(form, 'customHeaderHtml'),
      customFooterHtml: readCode(form, 'customFooterHtml'),
      ...images,
    };
    checkTexts(fields, errors);
    checkLinks(fields, errors);
    checkAccent(fields, errors);
    this.checkCustomTexts(fields, errors);
    if (!listTimeZones(view.fields.timeZone).includes(fields.timeZone)) {
      errors.set('timeZone', words.timeZoneUnknown);
    }
    return { fields, errors };
  }

  /**
   * Makes sure, just before a save, that every image chosen since the last one is in the store.
   *
   * @param fields - what is to be saved.
   * @param view - what is saved now. An image that stays the same is not read, so that a word can be changed while the store
   *   is down.
   * @returns the fields without the images that are gone, and what to say about those. While the store is down an image
   *   stays chosen, so that the form can be sent again.
   */
  async renewImages(fields: PageFields, view: ISettingsView): Promise<ISettingsReading> {
    const errors: Errors = new Map();
    const kept: PageFields = { ...fields };
    for (const { fileName, keyName } of imageSlots) {
      const key = fields[keyName];
      const isNew = key !== null && key !== view.fields[keyName];
      const error = isNew ? await this.uploads.renewImage(key) : undefined;
      if (error === undefined) {
        continue;
      }
      errors.set(fileName, error);
      if (error === settingsWords.images.gone) {
        kept[keyName] = null;
      }
    }
    return { fields: kept, errors };
  }

  /** Refuses a text of the team's own that cannot be on the page. */
  private checkCustomTexts(fields: PageFields, errors: Errors): void {
    for (const { name } of customTextFields) {
      const checker = name === 'customCss' ? this.styles : this.htmls;
      const problem = checker.findProblem(fields[name] ?? '');
      if (problem !== null) {
        errors.set(name, describeProblem(problem));
      }
    }
  }

  private async readImages(form: FormData, errors: Errors): Promise<ImageKeys> {
    const keys: ImageKeys = { logoKey: null, darkLogoKey: null, faviconKey: null };
    for (const slot of imageSlots) {
      const { key, error } = await this.uploads.readImage(form, slot);
      keys[slot.keyName] = key;
      if (error !== undefined) {
        errors.set(slot.fileName, error);
      }
    }
    return keys;
  }
}

/** @returns a field with code, as it was typed: a browser sends each line break as two characters. `null` for a blank one. */
function readCode(form: FormData, name: string): string | null {
  const value = form.get(name);
  return typeof value !== 'string' || value.trim() === '' ? null : value.replaceAll('\r\n', '\n');
}

/** @returns where the problem is, and what to do about it. */
function describeProblem({ column, fault, line, subject }: ICustomTextProblem): string {
  const reason = customWords.faults[fault](subject.slice(0, 80));
  return fault === CustomTextFault.tooLong
    ? reason
    : `${customWords.place(line, column)} ${reason}`;
}

/** @returns the links of which the text or the address is filled in. */
function readLinks(form: FormData): PageFields['links'] {
  const [labels = [], urls = []] = ['linkLabel', 'linkUrl'].map((name) =>
    form.getAll(name).map((value) => (typeof value === 'string' ? value.trim() : '')),
  );
  return labels
    .slice(0, settingsLimits.links)
    .map((label, place) => ({ label, url: toWholeAddress(urls[place] ?? '') }))
    .filter(({ label, url }) => label !== '' || url !== '');
}

/** @returns an address as a link needs it: one typed without its beginning gets `https://`, or `mailto:` for an email. */
function toWholeAddress(text: string): string {
  if (text === '' || /^[a-z][a-z\d+.-]*:/i.test(text)) {
    return text;
  }
  return /^[^\s/@]+@[^\s/@]+$/.test(text) ? `mailto:${text}` : `https://${text}`;
}

function checkTexts({ name, headline, description }: PageFields, errors: Errors): void {
  if (name === '') {
    errors.set('name', words.nameMissing);
  }
  const texts = { name, headline: headline ?? '', description: description ?? '' };
  for (const field of ['name', 'headline', 'description'] as const) {
    if (texts[field].length > settingsLimits[field]) {
      errors.set(field, words.tooLong(settingsLimits[field]));
    }
  }
}

function checkLinks({ links }: PageFields, errors: Errors): void {
  const [problem] = links.flatMap(({ label, url }) => describeLinkProblem(label, url) ?? []);
  if (problem !== undefined) {
    errors.set('links', problem);
  }
}

/** @returns what is wrong with a link; `null` when nothing is. */
function describeLinkProblem(label: string, url: string): string | null {
  if (url === '') {
    return words.linkUrlMissing(label);
  }
  if (!isSafeLink(url) || url.length > settingsLimits.linkUrl) {
    return words.linkUnsafe(url.slice(0, 80));
  }
  if (label === '') {
    return words.linkLabelMissing(url.slice(0, 80));
  }
  return label.length > settingsLimits.linkLabel ? words.tooLong(settingsLimits.linkLabel) : null;
}

/**
 * @returns the colour that was sent. The button beside a refused one takes its nearest shade instead, worked out from the field
 *   itself, so that the button does no harm when somebody has typed another colour since.
 */
function readAccent(form: FormData, theme: PageTheme): string | null {
  const colour = readOptionalText(form, 'accentColour')?.toLowerCase() ?? null;
  const isNearestTaken = form.has(nearestColourButtonName) && theme !== PageTheme.auto;
  return colour !== null && isNearestTaken && isColourText(colour)
    ? resolveReadableAccent(colour, theme)
    : colour;
}

/** Refuses a colour in which links could not be read. Where the reader's device decides, each look has a shade of its own. */
function checkAccent({ accentColour, theme }: PageFields, errors: Errors): void {
  if (accentColour === null) {
    return;
  }
  if (!isColourText(accentColour)) {
    errors.set('accentColour', words.notAColour(accentColour.slice(0, 80)));
    return;
  }
  if (theme === PageTheme.auto) {
    return;
  }
  const nearest = resolveReadableAccent(accentColour, theme);
  if (nearest !== accentColour) {
    // Rounded down, so that a contrast that is not enough never reads like one that is.
    const contrast = Math.floor(measureAccentContrast(accentColour, theme) * 10) / 10;
    errors.set('accentColour', words.hardToRead(accentColour, theme, contrast.toFixed(1), nearest));
  }
}
