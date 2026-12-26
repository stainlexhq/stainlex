import type { ApiToken, SignIn } from './types';

/**
 * Reads what the storage keeps of a sign-in.
 *
 * @returns `undefined` when it is something else, such as what another Worker stored in the same KV namespace.
 */
export function readSignIn(content: unknown): SignIn | undefined {
  if (!isObject(content)) {
    return undefined;
  }
  const { userId, options, apiToken } = content;
  const isOurs =
    typeof userId === 'string' &&
    isObject(options) &&
    Object.values(options).every((value) => typeof value === 'string') &&
    (apiToken === null || isApiToken(apiToken));
  return isOurs ? (content as unknown as SignIn) : undefined;
}

function isApiToken(content: unknown): content is ApiToken {
  if (!isObject(content)) {
    return false;
  }
  const { accessToken, refreshToken, expiresAt } = content;
  return (
    typeof accessToken === 'string' &&
    (refreshToken === null || typeof refreshToken === 'string') &&
    (expiresAt === null || typeof expiresAt === 'number')
  );
}

function isObject(content: unknown): content is Record<string, unknown> {
  return typeof content === 'object' && content !== null;
}
