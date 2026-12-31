import type { IAdminForm } from '../interfaces/i-admin-form.js';
import type {
  IChoiceField,
  IFileField,
  IFormField,
  ISwitchField,
  ITextField,
} from '../interfaces/i-form-field.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import { renderIcon } from './admin-icon.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** The name of the hidden field that holds the token of the session. */
export const formTokenField = 'formToken';

/**
 * Draws the forms of the admin and their fields (F50, look guide §6). Each works without a script, and each is given the
 * person who fills it in, so that no form goes out without the token of their session.
 */
export class AdminFormService {
  /**
   * Draws a form in a panel: its parts, then what will happen, and the button.
   *
   * @param form - the form.
   * @returns the form.
   */
  renderForm(form: IAdminForm): SafeHtml {
    const sections = form.sections.map(
      (section) => safeHtml`<div class="form-section">${section}</div>
`,
    );
    const heading =
      form.title === undefined
        ? ''
        : safeHtml`<div class="panel-header"><h2 class="panel-title">${form.title}</h2></div>
`;
    const buttonClass = form.isSecondary === true ? 'button button-secondary' : 'button';
    const button = safeHtml`<button class="${buttonClass}">${form.buttonLabel}</button>`;
    const buttons =
      form.wayOut === undefined
        ? button
        : safeHtml`<div class="actions">${form.wayOut}${button}</div>`;
    return safeHtml`<form class="panel" method="post" action="${form.path}"${form.hasFiles === true ? safeHtml` enctype="multipart/form-data"` : ''}${form.isDownload === true ? ' data-download' : ''} autocomplete="off">
${heading}${this.renderToken(form.member)}${this.renderHiddenFields(form.hiddenFields ?? new Map())}
${sections}<div class="form-send"><p>${form.consequence}</p>${buttons}</div>
</form>`;
  }

  /**
   * Draws a form that is folded away under its heading until somebody has use for it.
   *
   * @param title - the heading.
   * @param form - the form.
   * @param isOpen - whether it is open now.
   * @returns the form.
   */
  renderFoldedForm(title: string, form: Omit<IAdminForm, 'title'>, isOpen: boolean): SafeHtml {
    return safeHtml`<details class="panel form-fold"${isOpen ? ' open' : ''}><summary class="panel-header"><h2 class="panel-title">${title}</h2>${renderIcon('chevron')}</summary>
${this.renderForm(form)}</details>`;
  }

  /**
   * Draws fields the person does not see.
   *
   * @param fields - the values by name.
   * @returns the fields.
   */
  renderHiddenFields(fields: ReadonlyMap<string, string>): SafeHtml {
    const inputs = [...fields].map(
      ([name, value]) => safeHtml`<input type="hidden" name="${name}" value="${value}">`,
    );
    return safeHtml`${inputs}`;
  }

  /**
   * Draws the hidden field with the token, for a form that is not drawn by {@link renderForm}.
   *
   * @param member - who sends the form.
   * @returns the field.
   */
  renderToken(member: ISignedInMember): SafeHtml {
    return safeHtml`<input type="hidden" name="${formTokenField}" value="${member.formToken}">`;
  }

  /**
   * Draws a field for one line of text.
   *
   * @param field - the field.
   * @returns the label, the field, its help and its error.
   */
  renderTextField(field: ITextField): SafeHtml {
    return safeHtml`<div><label class="label" for="${field.name}">${field.label}</label><input class="input" type="text" id="${field.name}" name="${field.name}" value="${field.value}" ${this.renderTextRules(field)}>${this.renderNotes(field)}</div>`;
  }

  /**
   * Draws a field for a secret, such as the key of another service. Nothing puts a value into it, and no browser is to keep it.
   *
   * @param field - the field.
   * @returns the label, the field, its help and its error.
   */
  renderSecretField(field: IFormField): SafeHtml {
    return safeHtml`<div><label class="label" for="${field.name}">${field.label}</label><input class="input" type="password" id="${field.name}" name="${field.name}" autocomplete="off" spellcheck="false" required${this.renderDescription(field)}${this.renderFocus(field)}>${this.renderNotes(field)}</div>`;
  }

  /**
   * Draws a field for several lines of text.
   *
   * @param field - the field.
   * @returns the label, the field, its help and its error.
   */
  renderTextArea(field: ITextField): SafeHtml {
    // The first line break in a text area is not part of its text, so a text that begins with one keeps it.
    const isCode = field.isCode === true;
    return safeHtml`<div><label class="label" for="${field.name}">${field.label}</label><textarea class="${isCode ? 'input code-input' : 'input'}"${isCode ? safeHtml` spellcheck="false"` : ''} id="${field.name}" name="${field.name}" rows="${field.rowCount ?? 3}" ${this.renderTextRules(field)}>
${field.value}</textarea>${this.renderNotes(field)}</div>`;
  }

  /**
   * Draws a field for a file.
   *
   * @param field - the field.
   * @returns the label, the field, its help and its error.
   */
  renderFileField(field: IFileField): SafeHtml {
    return safeHtml`<div><label class="label" for="${field.name}">${field.label}</label><input class="input" type="file" id="${field.name}" name="${field.name}" accept="${field.accept}" data-max-bytes="${field.maxBytes}" data-too-large="${field.tooLargeText}"${this.renderDescription(field)}${this.renderFocus(field)}>${this.renderNotes(field)}</div>`;
  }

  /**
   * Draws a list to pick one value from.
   *
   * @param field - the field.
   * @returns the label, the list, its help and its error.
   */
  renderSelect(field: IChoiceField): SafeHtml {
    const options = field.options.map(
      ({ value, label }) =>
        safeHtml`<option value="${value}"${field.chosen.includes(value) ? ' selected' : ''}>${label}</option>`,
    );
    return safeHtml`<div><label class="label" for="${field.name}">${field.label}</label><select class="input" id="${field.name}" name="${field.name}"${field.isRequired === true ? ' required' : ''}${this.renderDescription(field)}${this.renderFocus(field)}>${options}</select>${this.renderNotes(field)}</div>`;
  }

  /**
   * Draws boxes to tick, any number of them, such as the parts an incident affects.
   *
   * @param field - the field; every ticked value is sent under its one name.
   * @returns the group of boxes, its help and its error.
   */
  renderCheckboxes(field: IChoiceField): SafeHtml {
    const choices = field.options.map(
      ({ value, label }, index) =>
        safeHtml`<label class="choice" data-filter-item="${label}"><input type="checkbox" name="${field.name}" value="${value}"${field.chosen.includes(value) ? ' checked' : ''}${index === 0 ? this.renderFocus(field) : ''}>${label}</label>`,
    );
    return this.renderGroup(field, safeHtml`<div class="part-choices">${choices}</div>`);
  }

  /**
   * Draws a box to tick that stands by itself.
   *
   * @param field - the field; it is sent with the value `on`.
   * @returns the box with its text.
   */
  renderSwitch({ name, label, isOn }: ISwitchField): SafeHtml {
    return safeHtml`<label class="choice"><input type="checkbox" name="${name}"${isOn ? ' checked' : ''}>${label}</label>`;
  }

  /**
   * Draws two to four words of which one is chosen, such as the state of an incident.
   *
   * @param field - the field.
   * @returns the group of words, its help and its error.
   */
  renderSegments(field: IChoiceField): SafeHtml {
    const choices = field.options.map(
      ({ value, label }, index) =>
        safeHtml`<label><input type="radio" name="${field.name}" value="${value}"${field.chosen.includes(value) ? ' checked' : ''}${index === 0 ? this.renderFocus(field) : ''}><span>${label}</span></label>`,
    );
    return this.renderGroup(field, safeHtml`<div class="segments">${choices}</div>`);
  }

  private renderGroup(field: IFormField, choices: SafeHtml): SafeHtml {
    return safeHtml`<fieldset${this.renderDescription(field)}><legend class="label">${field.label}</legend>${choices}${this.renderNotes(field)}</fieldset>`;
  }

  /** @returns the attributes that hold for one line and for several. */
  private renderTextRules(field: ITextField): SafeHtml {
    const limit = field.maxLength === undefined ? '' : safeHtml`maxlength="${field.maxLength}"`;
    const purpose = field.purpose === undefined ? '' : safeHtml` autocomplete="${field.purpose}"`;
    const example =
      field.placeholder === undefined ? '' : safeHtml` placeholder="${field.placeholder}"`;
    const suggestions =
      field.suggestionsId === undefined ? '' : safeHtml` list="${field.suggestionsId}"`;
    return safeHtml`${limit}${purpose}${example}${suggestions}${field.isRequired ? ' required' : ''}${this.renderDescription(field)}${field.isFirst === true ? ' autofocus' : this.renderFocus(field)}`;
  }

  /** @returns the attribute that starts at a field with an error, or it stays unseen below the edge of a phone. */
  private renderFocus({ error }: IFormField): string {
    return error === undefined ? '' : ' autofocus';
  }

  /** @returns the attributes that tie a field to its help and its error; nothing when it has neither. */
  private renderDescription(field: IFormField): SafeHtml {
    const ids = [
      ...(field.hint === undefined ? [] : [`${field.name}-hint`]),
      ...(field.error === undefined ? [] : [`${field.name}-error`]),
    ];
    const description = ids.length === 0 ? '' : safeHtml` aria-describedby="${ids.join(' ')}"`;
    return safeHtml`${description}${field.error === undefined ? '' : safeHtml` aria-invalid="true"`}`;
  }

  /** @returns the error and the help under a field. */
  private renderNotes(field: IFormField): SafeHtml {
    const error =
      field.error === undefined
        ? ''
        : safeHtml`<p class="field-error" id="${field.name}-error">${renderIcon('major')}<span>${field.error}</span></p>`;
    const hint =
      field.hint === undefined
        ? ''
        : safeHtml`<p class="hint" id="${field.name}-hint">${field.hint}</p>`;
    return safeHtml`${error}${hint}`;
  }
}
