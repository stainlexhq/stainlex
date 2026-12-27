// File generated from our OpenAPI spec by stainlex 0.0.0-test.

import type { MethodPermissions, McpMethod } from './methods-resolver';

/** Every method of the SDK, in the order the SDK declares them, those hidden from the code tool included. */
export const mcpMethods: readonly McpMethod[] = [
  {
    callName: 'client.albums.retrieve',
    name: 'albums.retrieve',
    httpMethod: 'get',
    httpPath: '/albums/{id}',
    isExposed: true,
  },
  {
    callName: 'client.albums.list',
    name: 'albums.list',
    httpMethod: 'get',
    httpPath: '/albums',
    isExposed: true,
  },
  {
    callName: 'client.albums.tracks.list',
    name: 'albums.tracks.list',
    httpMethod: 'get',
    httpPath: '/albums/{id}/tracks',
    isExposed: true,
  },
  {
    callName: 'client.artists.retrieve',
    name: 'artists.retrieve',
    httpMethod: 'get',
    httpPath: '/artists/{id}',
    isExposed: true,
  },
  {
    callName: 'client.artists.list',
    name: 'artists.list',
    httpMethod: 'get',
    httpPath: '/artists',
    isExposed: true,
  },
  {
    callName: 'client.artists.albums.list',
    name: 'artists.albums.list',
    httpMethod: 'get',
    httpPath: '/artists/{id}/albums',
    isExposed: true,
  },
  {
    callName: 'client.tracks.retrieve',
    name: 'tracks.retrieve',
    httpMethod: 'get',
    httpPath: '/tracks/{id}',
    isExposed: true,
  },
  {
    callName: 'client.tracks.list',
    name: 'tracks.list',
    httpMethod: 'get',
    httpPath: '/tracks',
    isExposed: true,
  },
  {
    callName: 'client.shows.retrieve',
    name: 'shows.retrieve',
    httpMethod: 'get',
    httpPath: '/shows/{id}',
    isExposed: true,
  },
  {
    callName: 'client.search.query',
    name: 'search.query',
    httpMethod: 'get',
    httpPath: '/search',
    isExposed: true,
  },
  {
    callName: 'client.me.retrieve',
    name: 'me.retrieve',
    httpMethod: 'get',
    httpPath: '/me',
    isExposed: true,
  },
  {
    callName: 'client.me.topArtists.list',
    name: 'me.topArtists.list',
    httpMethod: 'get',
    httpPath: '/me/top/artists',
    isExposed: true,
  },
];

/** What the server allows unless its flags say otherwise. */
export const configuredPermissions: MethodPermissions = {};
