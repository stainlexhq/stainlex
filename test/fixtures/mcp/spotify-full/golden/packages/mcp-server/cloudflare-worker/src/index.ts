// File generated from our OpenAPI spec by stainlex 0.0.0-test.

import manifest from '../../package.json';
import type { MethodEntry } from '../../src/docs-search';
import docsIndex from '../../src/docs-index.json';
import type { EndpointToolFile } from '../../src/endpoint-tools';
import endpointTools from '../../src/endpoint-tools.json';
import readme0 from '../../src/readmes/typescript.md';
import { createWorker } from './app';
import type { ServerConfig } from './types';

const serverConfig: ServerConfig = {
  version: (manifest as { version: string }).version,
  clientProperties: [],
  authorizationFlow: {
    authorizationUrl: 'https://accounts.spotify.com/authorize',
    tokenUrl: 'https://accounts.spotify.com/api/token',
    scopes: ['user-read-private', 'user-top-read'],
    option: 'accessToken',
  },
  methods: docsIndex as readonly MethodEntry[],
  readmes: [{ language: 'typescript', content: readme0 }],
  endpointTools: endpointTools as EndpointToolFile,
};

export default createWorker(serverConfig);
