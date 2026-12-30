import { isColourText, type PageFields, PageTheme, resolveReadableAccent } from '@stainlex/status';

import { customStyleHelp } from '../constants/custom-style-help.constant.js';
import { customTextFields } from '../constants/custom-text-fields.constant.js';
import { imageSlots } from '../constants/image-slots.constant.js';
import { settingsLimits } from '../constants/settings-limits.constant.js';
import { settingsWords } from '../constants/settings-words.constant.js';
import type { IFormField } from '../interfaces/i-form-field.js';
import type { IImageSlot } from '../interfaces/i-image-slot.js';
import type { ISettingsReading, ISettingsScreenTools } from '../interfaces/i-settings-screen.js';
import { renderIcon } from './admin-icon.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { nearestColourButtonName } from './settings-reading.service.js';
import { listTimeZones } from './time-zones.function.js';

const { custom: customWords, fields: labels, images: imageWords } = settingsWords;

/** How many empty rows for a link there are at least, and how many rows together. */
const emptyLinkRows = 1;
const leastLinkRows = 3;

/** The colour the picker opens with while the field is empty: `--status-accent` of the light theme. */
const usualAccentColour = '#0c7552';

/** Draws the fields of the settings (F50, SP-150 to SP-162; look guide §11). */
export class SettingsFormService {
  /** @param tools - what the screen works with. */
  constructor(private readonly tools: ISettingsScreenTools) {}

  /**
   * Draws all fields, the most used ones first.
   *
   * @param reading - the values, and what is wrong with them.
   * @returns the parts of the form.
   */
  renderSections(reading: ISettingsReading): readonly SafeHtml[] {
    return [
      this.renderWords(reading),
      safeHtml`${imageSlots.map((slot) => this.renderImage(reading, slot))}`,
      this.renderLook(reading),
      this.renderLinks(reading),
      this.renderPlace(reading),
      this.renderCustomTexts(reading),
    ];
  }

  /**
   * Lists the keys of the chosen images, which go with the form unseen: a file field cannot be filled in again.
   *
   * @param fields - the values.
   * @returns the keys by the names of their fields.
   */
  listImageKeys(fields: PageFields): Readonly<Record<string, string>> {
    return Object.fromEntries(imageSlots.map(({ keyName }) => [keyName, fields[keyName] ?? '']));
  }

  private renderWords({ fields, errors }: ISettingsReading): SafeHtml {
    const { forms } = this.tools;
    const texts = [
      { name: 'name', label: labels.name, hint: labels.nameHint, value: fields.name },
      {
        name: 'headline',
        label: labels.headline,
        hint: labels.headlineHint,
        value: fields.headline ?? '',
      },
      {
        name: 'description',
        label: labels.description,
        hint: labels.descriptionHint,
        value: fields.description ?? '',
      },
    ] as const;
    return safeHtml`${texts.map((text) =>
      forms.renderTextField({
        ...text,
        maxLength: settingsLimits[text.name],
        isRequired: text.name === 'name',
        ...toError(errors, text.name),
      }),
    )}`;
  }

  /** @returns the field for one image; once there is one, with the image and a box that takes it away. */
  private renderImage(reading: ISettingsReading, slot: IImageSlot): SafeHtml {
    const { accept, fileName: name, hint, label } = slot;
    const field = this.tools.forms.renderFileField({
      ...{ name, label, hint, accept, maxBytes: settingsLimits.imageBytes },
      tooLargeText: imageWords.tooLargeBeforeSending,
      ...toError(reading.errors, name),
    });
    return safeHtml`<div>${field}${this.renderChosenImage(reading.fields, slot)}${this.renderNameSwitch(reading.fields, slot)}</div>`;
  }

  /** @returns the image that is chosen now, on the ground it is made for: the field for the file cannot say which it is. */
  private renderChosenImage(
    fields: PageFields,
    { keyName, label, removeName }: IImageSlot,
  ): SafeHtml | string {
    const key = fields[keyName];
    if (key === null) {
      return '';
    }
    const isForDark =
      keyName === 'darkLogoKey' || (fields.theme === PageTheme.dark && fields.darkLogoKey === null);
    const theme = isForDark ? PageTheme.dark : PageTheme.light;
    return safeHtml`<div class="chosen-image"><span class="brand-sample" data-theme="${theme}"><img src="/${key}" alt="${imageWords.now(label)}"></span><label class="choice"><input type="checkbox" name="${removeName}"><span>${imageWords.remove}<span class="hidden-text">${imageWords.removeNamed(label)}</span></span></label></div>`;
  }

  /** @returns the box that hides the name beside the logo: under the first logo, once there is any. */
  private renderNameSwitch(
    { darkLogoKey, isNameInLogo, logoKey }: PageFields,
    { keyName }: IImageSlot,
  ): SafeHtml | string {
    const hasLogo = logoKey !== null || darkLogoKey !== null;
    return keyName === 'logoKey' && hasLogo
      ? this.tools.forms.renderSwitch({
          name: 'isNameInLogo',
          label: imageWords.nameInLogo,
          isOn: isNameInLogo,
        })
      : '';
  }

  private renderLook({ fields, errors }: ISettingsReading): SafeHtml {
    const { forms } = this.tools;
    const theme = forms.renderSegments({
      name: 'theme',
      label: labels.theme,
      hint: labels.themeHint,
      options: Object.values(PageTheme).map((value) => ({ value, label: labels.themes[value] })),
      chosen: [fields.theme],
    });
    const accentColour = forms.renderTextField({
      name: 'accentColour',
      label: labels.accentColour,
      hint: labels.accentColourHint,
      value: fields.accentColour ?? '',
      maxLength: settingsLimits.accentColour,
      isRequired: false,
      ...toError(errors, 'accentColour'),
    });
    // The script shows the picker and keeps the two in step. Without it, the colour of an empty field could not be told apart.
    return safeHtml`${theme}<div class="colour-field">${accentColour}<input class="input" type="color" value="${fields.accentColour ?? usualAccentColour}" aria-label="${labels.pickColour}" data-colour-of="accentColour" hidden></div>${renderNearestColour(fields, errors)}`;
  }

  /** @returns a row for each link and at least one empty one, so that a link can be added without a script. */
  private renderLinks({ fields: { links }, errors }: ISettingsReading): SafeHtml {
    const rowCount = Math.min(
      settingsLimits.links,
      Math.max(leastLinkRows, links.length + emptyLinkRows),
    );
    const error = errors.get('links');
    const problem =
      error === undefined
        ? ''
        : safeHtml`<p class="field-error" id="links-error">${renderIcon('major')}<span>${error}</span></p>`;
    const rows = Array.from({ length: rowCount }, (_, index) => {
      const { label = '', url = '' } = links[index] ?? {};
      const place = index + 1;
      return safeHtml`<div class="link-row"><input class="input" type="text" name="linkLabel" value="${label}" maxlength="${settingsLimits.linkLabel}" aria-label="${labels.linkLabelOf(place)}"><input class="input" type="text" inputmode="url" name="linkUrl" value="${url}" maxlength="${settingsLimits.linkUrl}" aria-label="${labels.linkUrlOf(place)}"${error !== undefined && index === 0 ? ' autofocus' : ''}></div>
`;
    });
    return safeHtml`<fieldset aria-describedby="links-hint${error === undefined ? '' : ' links-error'}"><legend class="label">${labels.links}</legend>
<div class="link-row" aria-hidden="true"><span class="sub-label">${labels.linkLabel}</span><span class="sub-label">${labels.linkUrl}</span></div>
${rows}${problem}<p class="hint" id="links-hint">${labels.linksHint(settingsLimits.links)}</p></fieldset>`;
  }

  private renderPlace({ fields, errors }: ISettingsReading): SafeHtml {
    const { forms } = this.tools;
    const timeZone = forms.renderSelect({
      name: 'timeZone',
      label: labels.timeZone,
      hint: labels.timeZoneHint,
      options: listTimeZones(fields.timeZone).map((value) => ({
        value,
        label: value.replaceAll('_', ' '),
      })),
      chosen: [fields.timeZone],
      ...toError(errors, 'timeZone'),
    });
    const search = forms.renderSwitch({
      name: 'isHiddenFromSearch',
      label: labels.isHiddenFromSearch,
      isOn: fields.isHiddenFromSearch,
    });
    const poweredBy = forms.renderSwitch({
      name: 'isPoweredByHidden',
      label: labels.isPoweredByHidden,
      isOn: fields.isPoweredByHidden,
    });
    return safeHtml`${timeZone}<div>${search}${poweredBy}</div>`;
  }

  /** @returns the team's own CSS and HTML, folded away: most teams never need them. They are open while one has a problem. */
  private renderCustomTexts({ fields, errors }: ISettingsReading): SafeHtml {
    const areas = customTextFields.map((field) =>
      this.tools.forms.renderTextArea({
        ...field,
        ...{ value: fields[field.name] ?? '', isRequired: false, isCode: true },
        ...toError(errors, field.name),
      }),
    );
    const isOpen = customTextFields.some(({ name }) => errors.has(name));
    return safeHtml`<details class="form-more"${isOpen ? ' open' : ''}><summary>${renderIcon('chevron')}${customWords.title}</summary>
<div class="form-more-body custom-texts"><p class="hint">${customWords.intro}</p>
${areas}
${renderStyleHelp()}
<p class="hint">${customWords.wayBack} <code>${customWords.wayBackCommand}</code>. ${customWords.wayBackResult}</p></div></details>`;
  }
}

/** @returns what is wrong with a field, the way a field takes it. */
function toError(errors: ReadonlyMap<string, string>, name: string): Pick<IFormField, 'error'> {
  const error = errors.get(name);
  return error === undefined ? {} : { error };
}

/** @returns the button that takes the nearest shade over for a colour that was refused, with the shade on it. */
function renderNearestColour(
  { accentColour, theme }: PageFields,
  errors: ReadonlyMap<string, string>,
): SafeHtml | string {
  const isRefused = accentColour !== null && isColourText(accentColour);
  if (!isRefused || !errors.has('accentColour') || theme === PageTheme.auto) return '';
  const nearest = resolveReadableAccent(accentColour, theme);
  return safeHtml`<button class="button button-secondary" name="${nearestColourButtonName}" value="yes" formaction="#preview"><svg class="icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="${nearest}" stroke="none"/></svg>${labels.takeNearestColour(nearest)}</button>`;
}

/** @returns the names a style can rely on, with an example to begin with. */
function renderStyleHelp(): SafeHtml {
  const { classes, example, properties } = customStyleHelp;
  const renderNames = (label: string, names: readonly string[]): SafeHtml =>
    safeHtml`<p class="hint">${label} ${names.map((name) => safeHtml`<code>${name}</code> `)}</p>`;
  return safeHtml`<details><summary>${renderIcon('chevron')}${customWords.names}</summary>
${renderNames(customWords.properties, properties)}
${renderNames(customWords.classes, classes)}
<p class="hint">${customWords.example}</p><pre class="code-text" tabindex="0">${example}</pre></details>`;
}
