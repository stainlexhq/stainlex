import { type ISdkModel, SecuritySchemeKind } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  buildAuthFixtureModel,
  withoutPerEndpointSecurity,
} from '../../test/auth-fixture-model.js';
import { createTestPythonModule } from './python-fixture.spec-support.js';

/** The generator version the specs stamp, so the bytes do not move with stainlex's own version. */
const generatorVersion = '0.0.0-spec';

/** Writes the SDK of a model. */
function writeSdk(model: ISdkModel): Promise<readonly IOutputFile[]> {
  return createTestPythonModule().pythonWriter.write(model, {
    generatorVersion,
    sdkJson: null,
    dependencyReleases: new Map(),
  });
}

/** Reads one file of the written SDK. */
function readFile(files: readonly IOutputFile[], path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`no ${path} in the output`);
  }
  return file.content;
}

describe('the written authentication (M5a task 414)', () => {
  let auth: ISdkModel;
  let legacy: ISdkModel;
  let oauth: ISdkModel;

  beforeAll(async () => {
    auth = await buildAuthFixtureModel('auth');
    legacy = await buildAuthFixtureModel('auth-legacy');
    oauth = await buildAuthFixtureModel('auth-oauth');
  });

  it('writes the three authentication fixtures: no shape is refused', () => {
    const { pythonWriter } = createTestPythonModule();

    expect([auth, legacy, oauth].map((model) => pythonWriter.inspect(model).shapes)).toEqual([
      [],
      [],
      [],
    ]);
  });

  describe('auth-legacy (every credential is sent)', () => {
    it('writes optional attributes, no raise, one helper per scheme and the keyword', async () => {
      const client = readFile(await writeSdk(legacy), 'src/acme/_client.py');

      expect(client).toContain('    api_key: str | None\n    bearer_token: str | None');
      expect(client).not.toContain('client option must be set');
      expect(client).toContain('return {**self._api_key_auth, **self._bearer_auth}');
      expect(client).toContain('return {"X-Api-Key": api_key}');
      expect(client).toContain('return {"Authorization": f"Token {bearer_token}"}');
    });

    it("writes A's _validate_headers, naming the options and the headers", async () => {
      const client = readFile(await writeSdk(legacy), 'src/acme/_client.py');

      expect(client).toContain(
        `'"Could not resolve authentication method. Expected either api_key or bearer_token to be set. Or for one of the \`X-Api-Key\` or \`Authorization\` headers to be explicitly omitted"'`,
      );
      expect(client).not.toContain('_ENDPOINT_SECURITY');
      expect(client).not.toContain('_prepare_options');
    });
  });

  describe('auth (per-endpoint security)', () => {
    it('writes the root and the options, and each method passes its own alternatives', async () => {
      const files = await writeSdk(auth);
      const client = readFile(files, 'src/acme/_client.py');
      const records = readFile(files, 'src/acme/resources/records.py');

      expect(client).toContain(
        '_ROOT_SECURITY: dict[str, list[str]] = {"ApiKeyAuth": [], "BearerAuth": [], "QueryKey": []}',
      );
      expect(client).toContain('"QueryKey": ["query_key"]');
      expect(client).toContain('alternatives = options.security');
      expect(client).not.toContain('_ENDPOINT_SECURITY');
      expect(records).toContain('security=[{"BearerAuth": []}]');
      expect(records).toContain('security=[{}, {"ApiKeyAuth": []}]');
      expect(records).toContain('security=[{"QueryKey": []}]');
    });

    it('passes no security when the edition has no per-endpoint security', async () => {
      const files = await writeSdk(legacy);

      expect(readFile(files, 'src/acme/resources/records.py')).not.toContain('security=');
    });

    it('asks only whether an optional credential is set, since a required one always is', async () => {
      const options = auth.client.options.map((option) =>
        option.name === 'api_key' ? { ...option, isRequired: true } : option,
      );
      const model = { ...auth, client: { ...auth.client, options } };
      const client = readFile(await writeSdk(model), 'src/acme/_client.py');

      expect(client).not.toContain('self.api_key is not None');
      expect(client).toContain('            return True');
      expect(client).toContain('            return self.bearer_token is not None');
    });

    it('writes no client-wide _validate_headers, which would refuse a call that needs none', async () => {
      const client = readFile(await writeSdk(auth), 'src/acme/_client.py');

      expect(client).not.toContain('_validate_headers');
      expect(client).not.toContain('OAuthTokens');
    });

    it('writes the query key into default_query only when it is set', async () => {
      const client = readFile(await writeSdk(auth), 'src/acme/_client.py');

      expect(client).toContain(
        '**({"api_key": self.query_key} if self.query_key is not None else {}),',
      );
    });
  });

  describe('auth-oauth (client credentials)', () => {
    it('validates the headers with the token Authorization beside the key, without per-endpoint security', async () => {
      const client = readFile(
        await writeSdk(withoutPerEndpointSecurity(oauth)),
        'src/acme/_client.py',
      );

      expect(client).toContain('if headers.get("X-Api-Key") or headers.get("Authorization"):');
      expect(client).toContain('Expected either api_key or client_id and client_secret to be set');
    });

    it("ships _oauth.py with the banner and the client's error, only with a token URL", async () => {
      const withFlow = await writeSdk(oauth);
      const withoutFlow = await writeSdk(auth);
      const manager = readFile(withFlow, 'src/acme/_oauth.py');

      expect(manager.startsWith('# File generated from our OpenAPI spec by stainlex')).toBe(true);
      expect(manager).toContain('raise ConformanceError(');
      expect(manager).not.toContain('__CLIENT__');
      expect(withoutFlow.map(({ path }) => path)).not.toContain('src/acme/_oauth.py');
    });

    it('creates the manager in both constructors and replays a rejected call once', async () => {
      const client = readFile(await writeSdk(oauth), 'src/acme/_client.py');

      expect(client).toContain('self._oauth_tokens = OAuthTokens(');
      expect(client).toContain('self._oauth_tokens = AsyncOAuthTokens(');
      expect(client.match(/except AuthenticationError:/g)).toHaveLength(2);
      expect(client).toContain('omit_headers=["X-Api-Key"]');
    });
  });

  describe('what no Python SDK shows is refused', () => {
    /** Inspects the `auth` model with these schemes, which its one bearer scheme is the base of. */
    function describeShapesWith(
      change: (
        bearer: ISdkModel['client']['securitySchemes'][number],
      ) => ISdkModel['client']['securitySchemes'],
    ): string[] {
      const bearer = auth.client.securitySchemes.find(({ name }) => name === 'BearerAuth');
      if (bearer === undefined) {
        throw new Error('the auth fixture has a bearer scheme');
      }
      const model = { ...auth, client: { ...auth.client, securitySchemes: change(bearer) } };
      return createTestPythonModule()
        .pythonWriter.inspect(model)
        .shapes.map(({ description }) => description);
    }

    it('a digest scheme', () => {
      expect(
        describeShapesWith((bearer) => [{ ...bearer, kind: SecuritySchemeKind.digest }]),
      ).toContain('security scheme BearerAuth: a digest scheme');
    });

    it('two schemes that write one header', () => {
      expect(describeShapesWith((bearer) => [bearer, { ...bearer, name: 'Other' }])).toContain(
        'security scheme Other: it writes the authorization header another scheme writes',
      );
    });

    it('a credential no option supplies', () => {
      expect(
        describeShapesWith((bearer) => [{ ...bearer, kind: SecuritySchemeKind.basic }]),
      ).toEqual(
        expect.arrayContaining([
          'security scheme BearerAuth: no client option for its username',
          'security scheme BearerAuth: no client option for its password',
        ]),
      );
    });
  });
});
