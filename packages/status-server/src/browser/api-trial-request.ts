import type { ITrialCall, ITrialRequest } from '../interfaces/i-trial-call.js';

/** What is wrong with what a person filled in. */
const words = {
  noKey: 'Paste a key first.',
  notAKey: 'This is not a key. A key is one word without spaces.',
  missing: (name: string): string => `Fill in ${name} first: letters, digits, "-" and "_".`,
};

/**
 * Makes the request of a reading call.
 *
 * @param call - the call, as the page was drawn with it.
 * @param values - what the person filled in, by the name of the parameter.
 * @param key - the key.
 * @returns the request to our own host; or what is wrong, in a sentence. It brings no session, so it can do what the key may
 *   do and no more, and it follows no redirect.
 */
export function buildTrialRequest(
  { path, parameters }: ITrialCall,
  values: ReadonlyMap<string, string>,
  key: string,
): ITrialRequest | string {
  if (!/^[\x21-\x7e]+$/.test(key)) {
    return key === '' ? words.noKey : words.notAKey;
  }
  const inPath = parameters.filter((name) => path.includes(`{${name}}`));
  const missing = inPath.find((name) => !/^[\w-]+$/.test(values.get(name) ?? ''));
  if (missing !== undefined) {
    return words.missing(missing);
  }
  const filled = path.replace(/\{(\w+)\}/g, (_, name: string) => values.get(name) ?? '');
  const query = new URLSearchParams(
    parameters
      .filter((name) => !inPath.includes(name))
      .map((name): [string, string] => [name, values.get(name) ?? ''])
      .filter(([, value]) => value !== ''),
  ).toString();
  return {
    address: query === '' ? filled : `${filled}?${query}`,
    request: {
      method: 'GET',
      headers: { Authorization: `Bearer ${key}` },
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    },
  };
}
