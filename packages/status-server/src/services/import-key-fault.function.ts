import { ImportKeyFault } from '../enums/import-key-fault.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';

/** How the newer keys of Instatus begin (raw 19 §1). Older ones have no such sign, and those of Statuspage none at all. */
const instatusKeyStart = 'inst_sk_';

/**
 * Says why a text is not sent to a service as its API key: a key must be one word that fits into a header, and never goes to another
 * service than its own.
 *
 * @param source - the service it would go to.
 * @param text - what somebody gave.
 * @returns the reason; `null` when it can be sent.
 */
export function findImportKeyFault(source: ImportSource, text: string): ImportKeyFault | null {
  if (text === '') return ImportKeyFault.missing;
  if (!/^[\x21-\x7e]{1,500}$/.test(text)) return ImportKeyFault.unusable;
  const isOfInstatus = text.startsWith(instatusKeyStart);
  return isOfInstatus && source !== ImportSource.instatus ? ImportKeyFault.ofInstatus : null;
}
