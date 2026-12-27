// File generated from our OpenAPI spec by stainlex 0.0.0-test.

/** The npm package of the SDK, which the sandbox may read. */
export const sdkPackageName = 'petstore';

/** One client option that holds a credential. */
export interface CredentialOption {
  /** Its name, as the client's constructor takes it. */
  name: string;
  /** Whether its value is hidden in what the API answers. A user name is not, as it may be ordinary data. */
  isSecret: boolean;
}

/** The client options the sandbox gets a stand-in for, never their value. */
export const credentialOptions: readonly CredentialOption[] = [
  { name: 'apiKey', isSecret: true },
  { name: 'petstoreAuthValue', isSecret: true },
];

/** The headers that carry a credential, besides `Authorization` and `Cookie`. */
export const credentialHeaders: readonly string[] = ['api_key'];

/** The query parameters that carry a credential. */
export const credentialQueryNames: readonly string[] = [];

/** The environment variables the sandbox gets with their values, because none holds a credential. */
export const openVariables: readonly string[] = [];

/** The variable that sets how much the client logs. The sandbox may read it and finds it unset. */
export const logVariable = 'PETSTORE_LOG';

/** The oldest Deno the sandbox is safe on. */
export const minimumDenoVersion = '2.9';
