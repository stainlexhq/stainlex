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
