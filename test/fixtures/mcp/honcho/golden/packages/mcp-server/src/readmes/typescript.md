# honcho-ai API Library

This library provides convenient access to the Honcho REST API from server-side TypeScript or JavaScript.

The REST API documentation can be found at [https://docs.honcho.dev](https://docs.honcho.dev).

## MCP Server

Use the Honcho API from an AI assistant with [`@honcho-ai/mcp`](https://www.npmjs.com/package/%40honcho-ai%2Fmcp), its MCP server. The package's page has the setup for each client, and one click adds it to VS Code:

[![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_Server-0098FF?style=flat-square&logo=visualstudiocode&logoColor=white)](https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522honcho_ai_core_api%2522%252C%2522type%2522%253A%2522stdio%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522%2540honcho-ai%252Fmcp%2522%255D%252C%2522env%2522%253A%257B%2522HONCHO_API_KEY%2522%253A%2522your-HONCHO_API_KEY%2522%257D%257D)

## Installation

```sh
npm install @honcho-ai/core
```

## Usage

```ts
import Honcho from '@honcho-ai/core';

const client = new Honcho();
```

## Handling errors

When the library is unable to connect to the API, or if the API returns a non-success status code (a 4xx or 5xx response), a subclass of `APIError` is thrown.

Error codes are as follows:

| Status Code | Error Type                 |
| ----------- | -------------------------- |
| 400         | `BadRequestError`          |
| 401         | `AuthenticationError`      |
| 403         | `PermissionDeniedError`    |
| 404         | `NotFoundError`            |
| 409         | `ConflictError`            |
| 422         | `UnprocessableEntityError` |
| 429         | `RateLimitError`           |
| >=500       | `InternalServerError`      |
| N/A         | `APIConnectionError`       |

### Retries

Certain errors are automatically retried 2 times by default, with a short exponential backoff. Connection errors (for example, due to a network connectivity problem), 408 Request Timeout, 409 Conflict, 429 Rate Limit, and >=500 Internal errors are all retried by default.

You can use the `maxRetries` option to configure or disable this:

```ts
// Configure the default for all requests:
const client = new Honcho({
  maxRetries: 0, // default is 2
});
```

### Timeouts

Requests time out after 60 seconds by default. You can configure this with a `timeout` option, in milliseconds, which applies to each attempt of a request:

```ts
// Configure the default for all requests:
const client = new Honcho({
  timeout: 20 * 1000, // 20 seconds (default is 60 seconds)
});
```

On timeout, an `APIConnectionTimeoutError` is thrown once the attempts, retries included, have all timed out.

## Pagination

List methods in the Honcho API are paginated, and return a page that is also an async iterable of its items across every page.

You can use the `for await … of` syntax to iterate through items across all pages:

```ts
for await (const item of client.workspaces.peers.list('REPLACE_ME', {})) {
  console.log(item);
}
```

Alternatively, you can request a single page at a time:

```ts
let page = await client.workspaces.peers.list('REPLACE_ME', {});
for (const item of page.getPaginatedItems()) {
  console.log(item);
}

while (page.hasNextPage()) {
  page = await page.getNextPage();
  // ...
}
```

## Advanced usage

### Raw responses

A method returns a promise with two more ways to reach the HTTP response. `.asResponse()` resolves when the headers arrive and leaves the body unread; `.withResponse()` waits for the body and resolves to the parsed data and the response together.

### Logging

The client logs at `warn` by default. Set the `logLevel` option, or the `HONCHO_LOG` environment variable, to `debug`, `info`, `warn`, `error` or `off`. Credentials are written as `***`.

```ts
const client = new Honcho({
  logLevel: 'debug', // log every request and response
});
```

Pass a `logger` with `debug`, `info`, `warn` and `error` methods to write the lines somewhere other than `console`.

### Calling an endpoint that has no method

For an endpoint the SDK does not wrap, call `.get`, `.post`, `.patch`, `.put` or `.delete` on the client with the path. The request is authenticated, retried and timed out like any method call.

```ts
await client.post('/example/path', {
  body: { example: true },
  query: { debug: '1' },
});
```

### Browser support

The client throws when it is constructed in a browser-like environment, because every user of the page could read the credentials it sends. Call the API from your server.

## Versioning

The version of this package is the `version` in its `package.json`. The client sends it in the `User-Agent` header of every request.

## Requirements

TypeScript >= 4.9 is supported.

Node.js 18 or later is supported. The library depends on nothing else: it uses the global `fetch`.

This SDK was generated with [stainlex](https://stainlex.dev), the open-source Stainless alternative.
