/**
 * The WebSocket packages a TypeScript SDK with a written websocket method declares as
 * devDependencies, by name, at the exact versions `@stainlex/conformance` pins for the fixture SDKs
 * and stainlex's root installs for the check toolchain (OD-23, D78, OD-28): `ws` and `@types/ws`
 * (D23, F21). No other SDK declares either.
 *
 * @remarks
 * Declared once here. `typescript-package-files.service.spec.ts` asserts that each value equals the
 * one in `packages/conformance/package.json` and in the root `package.json`, so a fixture compiles
 * and `stainlex build`'s check step type-checks against the versions the SDK declares.
 */
export const sdkWebSocketDependencies = {
  '@types/ws': '8.18.2',
  ws: '8.23.4',
};

/** The package a WebSocket SDK declares as a peer dependency: `ws`, which only `ws.ts` imports. */
export const webSocketPeerPackageName = 'ws';

/**
 * The version range of the `ws` peer: the reference SDK's caret range (OA `package.json`, WS-M2b 7;
 * OD-27). A published library takes a range so its consumers' own `ws` satisfies it; the exact pins
 * above stay where stainlex controls the install.
 */
export const webSocketPeerRange = '^8.18.0';
