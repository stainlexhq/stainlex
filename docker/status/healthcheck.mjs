#!/usr/bin/env node
// The image's HEALTHCHECK for `stainlex status serve` (F50, design part 3 §16.1).
//
// Asks the admin for `/healthz` and exits 0 when it answers 200: the server finished the work of a minute lately. Any
// other answer, or none, exits 1. Docker's own `--timeout` ends a probe that hangs.
//
// The image has no curl. The script is standalone, so it needs nothing but Node.
//
// Usage: node healthcheck.mjs [address]      (default http://127.0.0.1:8080/healthz)

import process from 'node:process';

/** The admin inside its own container, on the default port of `status serve`. */
const defaultAddress = 'http://127.0.0.1:8080/healthz';

const response = await globalThis.fetch(process.argv[2] ?? defaultAddress).catch(() => null);
process.exitCode = response?.ok === true ? 0 : 1;
