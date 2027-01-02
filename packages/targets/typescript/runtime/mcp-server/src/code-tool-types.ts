/** What the server hands the sandbox on stdin, as one JSON document. It holds no credential. */
export interface CodeRequest {
  /** The code the model wrote. */
  code: string;
  /** The base URL of this call's gate. */
  gateUrl: string;
  /** The client options the server has a credential for, and any other that an HTTP caller set. */
  heldCredentials: readonly string[];
  /** How code calls each method it may call, for example `client.users.list`. */
  allowedCalls: readonly string[];
}

/** Writes the line with which the sandbox says, before it gets any code, which process it is. */
export function toProcessLine(pid: number): string {
  return `process ${pid}\n`;
}

/** Reads the number of the sandbox's process from what was written so far. */
export function readProcessLine(output: string): number | undefined {
  const pid = /^process (\d+)\n/m.exec(output)?.[1];
  return pid === undefined ? undefined : Number(pid);
}

/**
 * What the sandbox writes on stdout at its end, as one line of JSON. The code can write there too, so it is not trusted.
 */
export interface CodeResult {
  isError: boolean;
  /** What `run` returned, as text. */
  value: string;
  /** What the code logged. */
  log: string;
  /** What the code wrote as warnings and errors, and why it failed if it did. */
  errors: string;
}

/** The folder of the gate under which a call names the host it is for. */
export const hostFolder = '/__host/';

/** The header in which the sandbox's client says which security requirement its method has. */
export const securityHeader = 'x-stainlex-security';

/** Shortens a text to a number of characters, and says so. */
export function cutText(text: string, limit: number): string {
  const notice = `\n[Cut: more than ${limit} characters. Return only the fields you need, or fewer items.]`;
  return text.length <= limit ? text : `${text.slice(0, Math.max(0, limit - notice.length))}${notice}`;
}
