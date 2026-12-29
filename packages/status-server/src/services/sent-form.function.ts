import { RequestRefusedException } from '../exceptions/request-refused.exception.js';

/**
 * Reads the text of one field of a sent form.
 *
 * @param form - the form.
 * @param name - the field.
 * @returns its text without spaces around it; an empty text when it was not sent, or is a file.
 */
export function readText(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Reads the text of a field that may stay empty.
 *
 * @param form - the form.
 * @param name - the field.
 * @returns its text; `null` when there is none.
 */
export function readOptionalText(form: FormData, name: string): string | null {
  const text = readText(form, name);
  return text === '' ? null : text;
}

/**
 * Reads a field that every form of ours sends.
 *
 * @param form - the form.
 * @param name - the field.
 * @param pattern - what our own forms put there.
 * @returns its text.
 * @throws {RequestRefusedException} 400 for anything else.
 */
export function requireText(form: FormData, name: string, pattern: RegExp): string {
  const text = readText(form, name);
  if (!pattern.test(text)) {
    throw new RequestRefusedException(400);
  }
  return text;
}

/**
 * Reads a field with a list, such as the ids of components.
 *
 * @param form - the form.
 * @param name - the field: sent several times, or once with a space between the values.
 * @returns the values, each once, in their order.
 */
export function readList(form: FormData, name: string): string[] {
  const texts = form.getAll(name).filter((value) => typeof value === 'string');
  const values = texts.join(' ').split(' ');
  return [...new Set(values.filter((value) => value !== ''))];
}
