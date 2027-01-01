/** @returns a text as it was before it was put into markup. */
function readEscaped(text: string): string {
  return text
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}

/** @returns the text of an attribute, unescaped. */
function readAttribute(tag: string, name: string): string | null {
  const value = new RegExp(String.raw`\s${name}="([^"]*)"`).exec(tag)?.[1];
  return value === undefined ? null : readEscaped(value);
}

/** @returns the boxes and the lines of text; a box without a tick is not sent. */
function readInputs(markup: string): Array<[string, string]> {
  return [...markup.matchAll(/<input[^>]*>/g)]
    .map(([tag]) => tag)
    .filter((tag) => !/ type="(?:file|color)"/.test(tag))
    .filter((tag) => !/type="(?:checkbox|radio)"/.test(tag) || / checked[ >]/.test(tag))
    .map((tag) => [readAttribute(tag, 'name') ?? '', readAttribute(tag, 'value') ?? 'on']);
}

/** @returns the chosen value of each list, which is the first one when none is marked. */
function readLists(markup: string): Array<[string, string]> {
  return [...markup.matchAll(/(<select[^>]*>).*?<\/select>/gs)].map(([list, tag = '']) => {
    const chosen = / value="([^"]*)" selected/.exec(list) ?? /<option value="([^"]*)"/.exec(list);
    return [readAttribute(tag, 'name') ?? '', chosen?.[1] ?? ''];
  });
}

/** @returns the fields for several lines. The line break after the tag is not part of the text. */
function readTextAreas(markup: string): Array<[string, string]> {
  const areas = markup.matchAll(/(<textarea[^>]*>)\n?(.*?)<\/textarea>/gs);
  return [...areas].map(([, tag = '', text = '']) => [
    readAttribute(tag, 'name') ?? '',
    readEscaped(text),
  ]);
}

/** Puts the value of each field into the form, as a browser does when it sends one. */
function readFields(markup: string): URLSearchParams {
  return new URLSearchParams([
    ...readInputs(markup),
    ...readLists(markup),
    ...readTextAreas(markup),
  ]);
}

/**
 * Finds a form of a page and what a browser without a script would send with it.
 *
 * @param html - the page.
 * @param marker - markup that stands in that form alone.
 * @returns where it goes and its fields, for a spec to change like a person does.
 */
export function readSentForm(
  html: string,
  marker: string,
): { path: string; form: URLSearchParams } {
  const forms = [...html.matchAll(/<form[^>]*>.*?<\/form>/gs)].map(([markup]) => markup);
  const found = forms.filter((markup) => markup.includes(marker));
  const [markup] = found;
  if (markup === undefined || found.length > 1) {
    throw new Error(`${String(found.length)} forms have ${marker}`);
  }
  return { path: readAttribute(markup, 'action') ?? '', form: readFields(markup) };
}

/** A form of a page, as a press on one of its buttons sends it without a script. */
export interface IPressedForm {
  /** Where it goes. */
  path: string;
  /** Its fields, the pressed button included. */
  form: URLSearchParams;
}

/**
 * Finds every form of a page that changes something.
 *
 * @param html - the page.
 * @returns each form once for each of its buttons.
 */
export function readPressedForms(html: string): IPressedForm[] {
  const forms = [...html.matchAll(/<form[^>]* method="post"[^>]*>.*?<\/form>/gs)];
  return forms.flatMap(([markup]) => {
    const buttons = [...markup.matchAll(/<button[^>]*>/g)].map(([tag]) => tag);
    return buttons
      .filter((tag) => !/ type="button"| disabled/.test(tag))
      .map((tag) => {
        const form = readFields(markup);
        const name = readAttribute(tag, 'name');
        if (name !== null) form.append(name, readAttribute(tag, 'value') ?? '');
        const action = readAttribute(tag, 'formaction') ?? readAttribute(markup, 'action') ?? '';
        return { path: action.replace(/#.*$/, ''), form };
      });
  });
}

/** @returns the text a person reads in a part of a page, without its markup. */
export function readWords(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replaceAll('&#39;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
    .replace(/\s+/g, ' ');
}
