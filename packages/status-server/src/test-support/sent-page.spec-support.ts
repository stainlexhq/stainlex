/** @returns the text of an attribute, unescaped. */
function readAttribute(tag: string, name: string): string | null {
  const value = new RegExp(String.raw`\s${name}="([^"]*)"`).exec(tag)?.[1];
  return value?.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&') ?? null;
}

/** @returns the name and the value of a field. */
function toEntry(tag: string, value: string): [string, string] {
  return [readAttribute(tag, 'name') ?? '', value];
}

/** Puts the value of each field into the form, as a browser does when it sends one. */
function readFields(markup: string): URLSearchParams {
  const inputs = [...markup.matchAll(/<input[^>]*>/g)]
    .map(([tag]) => tag)
    .filter((tag) => !/ type="(?:file|color)"/.test(tag))
    .filter((tag) => !/ type="(?:checkbox|radio)"/.test(tag) || / checked[ >]/.test(tag))
    .map((tag) => toEntry(tag, readAttribute(tag, 'value') ?? 'on'));
  const lists = [...markup.matchAll(/<select[^>]*>.*?<\/select>/gs)].map(([list]) => {
    const chosen = / value="([^"]*)" selected>/.exec(list) ?? /<option value="([^"]*)"/.exec(list);
    return toEntry(list, chosen?.[1] ?? '');
  });
  return new URLSearchParams([...inputs, ...lists]);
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

/** @returns the text a person reads in a part of a page, without its markup. */
export function readWords(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replaceAll('&#39;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')
    .replace(/\s+/g, ' ');
}
