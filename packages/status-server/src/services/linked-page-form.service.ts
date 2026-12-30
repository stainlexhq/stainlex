import { ChangeRefusal, ChangeRefusedException, type ILinkedPage } from '@stainlex/status';

import { componentTextLimits } from '../constants/component-text-limits.constant.js';
import { linkedLogoField } from '../constants/image-slots.constant.js';
import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import { settingsLimits } from '../constants/settings-limits.constant.js';
import { settingsWords } from '../constants/settings-words.constant.js';
import type { IFormField } from '../interfaces/i-form-field.js';
import type { ILinkedPageReading } from '../interfaces/i-linked-page-reading.js';
import type {
  ILinkedPageScreenTools,
  ILinkedPageScreenView,
} from '../interfaces/i-linked-page-screen.js';
import { checkComponentTexts } from './check-component-texts.function.js';
import { ImageUploadService } from './image-upload.service.js';
import {
  groupSuggestionsId,
  renderGroupSuggestions,
  tryLinkedAddress,
} from './linked-page-facts.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readOptionalText, readText } from './sent-form.function.js';

const { found: foundWords, one: words } = linkedPageWords;

const { images: imageWords } = settingsWords;

/** Draws the fields of one listed status page, and reads them back (F50, hub design H3.4). */
export class LinkedPageFormService {
  private readonly uploads: ImageUploadService;

  /** @param tools - what the screens of the status hub work with. */
  constructor(private readonly tools: ILinkedPageScreenTools) {
    this.uploads = new ImageUploadService(tools.images, tools.reportFailure);
  }

  /**
   * Draws the fields.
   *
   * @param view - the list, for the groups there are.
   * @param reading - the values, and what is wrong with them.
   * @returns the one part of the form.
   */
  renderFields(view: ILinkedPageScreenView, { errors, fields }: ILinkedPageReading): SafeHtml {
    const { forms } = this.tools;
    const { name: maxLength } = componentTextLimits;
    const name = forms.renderTextField({
      ...{ name: 'name', label: foundWords.name, value: fields.name },
      ...{ maxLength, isRequired: true, ...toError(errors, 'name') },
    });
    const address = forms.renderTextField({
      ...{ name: 'address', label: words.address, value: fields.url, hint: words.addressHint },
      ...{ isRequired: true, ...toError(errors, 'address') },
    });
    const group = forms.renderTextField({
      ...{ name: 'group', label: foundWords.group, value: fields.groupName ?? '' },
      ...{ hint: words.groupHint, suggestionsId: groupSuggestionsId },
      ...{ maxLength, isRequired: false, ...toError(errors, 'group') },
    });
    const isRead = forms.renderSwitch({
      ...{ name: 'isRead', label: words.showState, isOn: fields.isRead },
    });
    return safeHtml`${name}${address}${group}${this.renderLogo(fields.logoKey, errors)}${isRead}${renderGroupSuggestions(view)}`;
  }

  /** @returns the hidden field with the key of the chosen logo: a field for a file cannot be filled in again. */
  toHiddenLogo(logoKey: string | null): Readonly<Record<string, string>> {
    return { [linkedLogoField.keyName]: logoKey ?? '' };
  }

  /**
   * Reads the sent form.
   *
   * @param form - the form.
   * @param view - the list as it is.
   * @param line - the line it is about.
   * @returns the values, and what does not fit. A new logo is stored already, and nothing names it yet.
   */
  async readForm(
    form: FormData,
    view: ILinkedPageScreenView,
    line: ILinkedPage,
  ): Promise<ILinkedPageReading> {
    const typedUrl = readText(form, 'address');
    const url = tryLinkedAddress(typedUrl);
    const groupName = readOptionalText(form, 'group');
    const logo = await this.uploads.readImage(form, linkedLogoField);
    const fields = {
      name: readText(form, 'name'),
      url: url ?? typedUrl,
      groupName,
      logoKey: logo.key,
      isRead: form.has('isRead'),
    };
    const problems = [
      ['name', checkComponentTexts(fields.name).get('name')],
      ['group', groupName === null ? undefined : checkComponentTexts(groupName).get('name')],
      ['address', this.findAddressProblem(url, view, line)],
      [linkedLogoField.fileName, logo.error ?? (await this.renewLogo(logo.key, line))],
    ] as const;
    const errors = new Map(
      problems.flatMap(([name, error]) => (error === undefined ? [] : [[name, error] as const])),
    );
    const isGone = errors.get(linkedLogoField.fileName) === imageWords.gone;
    return { fields: isGone ? { ...fields, logoKey: null } : fields, errors };
  }

  /** @returns what the list refuses of an address that fitted when it was read; none for any other failure. */
  readRefusal(error: unknown): ReadonlyMap<string, string> {
    const isTaken =
      error instanceof ChangeRefusedException && error.refusal === ChangeRefusal.linkedAddressTaken;
    return new Map(isTaken ? [['address', foundWords.refusals.taken]] : []);
  }

  /** @returns why a line cannot have an address; the address is not asked, as the next minute's reading does. */
  private findAddressProblem(
    url: string | null,
    { lines }: ILinkedPageScreenView,
    { id }: ILinkedPage,
  ): string | undefined {
    if (url === null) return foundWords.refusals.unusable;
    const isTaken = lines.some((line) => line.id !== id && line.url === url);
    const own = this.tools.lookUps.findOwnHostRefusal(url);
    return own ?? (isTaken ? foundWords.refusals.taken : undefined);
  }

  /** Stores a new logo once more, so that the sweep of the public store does not take it. The one that is saved stays unread. */
  private async renewLogo(
    key: string | null,
    { logoKey }: ILinkedPage,
  ): Promise<string | undefined> {
    return key === null || key === logoKey ? undefined : this.uploads.renewImage(key);
  }

  /** @returns the field for the logo; once there is one, with it and a box that takes it away. It is always our own copy. */
  private renderLogo(logoKey: string | null, errors: ILinkedPageReading['errors']): SafeHtml {
    const { accept, fileName, hint, label, removeName } = linkedLogoField;
    const field = this.tools.forms.renderFileField({
      ...{ name: fileName, label, hint, accept, maxBytes: settingsLimits.imageBytes },
      tooLargeText: imageWords.tooLargeBeforeSending,
      ...toError(errors, fileName),
    });
    if (logoKey === null) return field;
    const box = this.tools.forms.renderSwitch({
      ...{ name: removeName, label: words.removeLogo, isOn: false },
    });
    return safeHtml`<div>${field}<div class="chosen-image"><span class="brand-sample"><img src="/${logoKey}" alt="${imageWords.now(label)}"></span>${box}</div></div>`;
  }
}

/** @returns what is wrong with a field, the way a field takes it. */
function toError(errors: ReadonlyMap<string, string>, name: string): Pick<IFormField, 'error'> {
  const error = errors.get(name);
  return error === undefined ? {} : { error };
}
