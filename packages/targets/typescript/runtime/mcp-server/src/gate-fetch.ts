import { hostFolder } from './code-tool-types';

/** Creates a `fetch` that sends a call for any other address to the gate, which knows the hosts of the API. */
export function createGateFetch(gateUrl: string, send: typeof fetch = fetch): typeof fetch {
  return (input, init) => {
    const address = new URL(input instanceof Request ? input.url : input);
    if (address.href.startsWith(`${gateUrl}/`)) {
      return send(input, init);
    }
    const throughGate = `${gateUrl}${hostFolder}${address.host}${address.pathname}${address.search}`;
    return send(input instanceof Request ? new Request(throughGate, input) : throughGate, init);
  };
}
