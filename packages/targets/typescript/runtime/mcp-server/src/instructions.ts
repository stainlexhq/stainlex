import { readFile } from 'node:fs/promises';

/** What the instructions are made from. */
export interface InstructionsSource {
  /** What to call the API. */
  apiName: string;
  /** The tools the server offers. No other tool is mentioned. */
  toolKinds: ReadonlyArray<'code' | 'docs'>;
  /** How long one request to the API may take when submitted code makes it, in seconds. */
  requestLimitSeconds: number;
  /** How long one run of submitted code may take, in seconds. */
  runLimitSeconds: number;
  /** What the server was generated to say besides. */
  configuredInstructions: string | undefined;
  /** A file whose text replaces everything else. */
  customInstructionsPath: string | undefined;
}

/**
 * Gives the text that tells an AI model how to use the server.
 *
 * @throws Error when the file of custom instructions cannot be read.
 */
export async function readInstructions(source: InstructionsSource): Promise<string> {
  const { customInstructionsPath: path } = source;
  if (path === undefined) {
    return buildInstructions(source);
  }
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    throw new Error(
      `--custom-instructions-path: cannot read ${JSON.stringify(path)}. Give the path of a text file this server can read.`,
      { cause: error },
    );
  }
}

function buildInstructions({
  apiName,
  toolKinds,
  requestLimitSeconds,
  runLimitSeconds,
  configuredInstructions = '',
}: InstructionsSource): string {
  const hasCode = toolKinds.includes('code');
  const parts = [
    hasCode ?
      `This server lets you use the ${apiName} API.`
    : `This server lets you read about the ${apiName} API. It cannot call the API.`,
    ...(toolKinds.includes('docs') ?
      [
        `\`search_docs\` searches the API's documentation.${hasCode ? ' Use it first' : ' Use it'} when you do not know which method fits a task, or what a method takes and returns.`,
      ]
    : []),
    ...(hasCode ?
      [
        '`execute` runs TypeScript you write, with a client of the API ready to use. Do as much of a task as you can in one run: loop, filter and combine in the code, and return only what you need.',
        `Each request to the API may take up to ${requestLimitSeconds} seconds, and each run of \`execute\` about ${runLimitSeconds / 60} minutes. Split longer work into several runs.`,
      ]
    : []),
    ...(configuredInstructions.trim() === '' ?
      []
    : [`## Additional Instructions\n\n${configuredInstructions.trim()}`]),
  ];
  return parts.join('\n\n');
}
