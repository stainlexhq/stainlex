import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a value is put into an attribute without quotes, where a space in it would begin another attribute and
 * escaping does not help.
 */
export class HtmlAttributeUnquotedException extends DomainException {
  readonly code = 'htmlAttributeUnquoted';

  readonly exitCode = 1;

  constructor() {
    super('A value in an HTML attribute needs quotes around it.');
  }
}
