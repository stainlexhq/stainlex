import { EnvService } from '@stainlex/core';
import { postmanApiBaseUrl } from '@stainlex/postman';
import type { Command } from 'commander';

import {
  postmanDefaultApiKeyVariable,
  postmanDefaultOutputDirectory,
} from '../constants/postman-command-defaults.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IPostmanPushCommandOptions } from '../interfaces/i-postman-push-command-options.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import { PostmanPushReporterService } from './postman-push-reporter.service.js';

/**
 * Adds `stainlex postman push` to the `postman` group (F49, design 2 §5.1, D159, D160, D163).
 *
 * @remarks
 * The command checks the usage that needs only flags and the environment, as commander usage errors (exit `2`):
 * no collection UID without `--create` (`stainlex.postmanCollection`), `--create` without `--workspace`
 * (`stainlex.postmanWorkspace`). It reads `POSTMAN_COLLECTION_UID` and the key through core's `EnvService`, then
 * calls `IStainlexCore.postman.push`; the key goes into the request only, never into a message or the output.
 */
export class PostmanPushCommandService {
  private readonly envService = new EnvService();

  private readonly postmanPushReporterService: PostmanPushReporterService;

  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   */
  constructor(diagnosticsReporterService: DiagnosticsReporterService) {
    this.postmanPushReporterService = new PostmanPushReporterService(diagnosticsReporterService);
  }

  /**
   * Adds `push` with its flags.
   *
   * @param postman - the `postman` command.
   * @param commandRun - the run the command calls the Postman module for.
   */
  register(postman: Command, commandRun: ICommandRun): void {
    postman
      .command('push')
      .summary(
        "Upload the collection postman generate wrote into your Postman collection, keeping your team's edits.",
      )
      .description(
        "Upload the collection file `stainlex postman generate` wrote into your Postman collection. Use it after each generate to publish the change. Push keeps what your team edited in Postman: the collection's description and scripts, each request's scripts and saved examples, and the requests stainlex did not generate. With `--create --workspace <id>` it creates the collection the first time.",
      )
      .option(
        '--out <dir>',
        'the directory holding the generated collection file',
        postmanDefaultOutputDirectory,
      )
      .option(
        '--collection <uid>',
        'the UID of the collection to update (default: POSTMAN_COLLECTION_UID)',
      )
      .option(
        '--api-key-env <NAME>',
        'the variable that holds the Postman API key',
        postmanDefaultApiKeyVariable,
      )
      .option('--api-url <url>', "the Postman API's base URL", postmanApiBaseUrl)
      .option(
        '--prune',
        "remove requests the generated collection no longer has (Postman's orphan requests)",
        false,
      )
      .option('--dry-run', 'read the collection and print the change, send nothing else', false)
      .option('--create', 'create the collection when it does not exist, in --workspace', false)
      .option('--workspace <id>', 'the workspace --create creates the collection in')
      .action(async (options: IPostmanPushCommandOptions, command: Command) => {
        const globals = command.optsWithGlobals<ICliOptions>();
        const collectionUid = this.resolveCollectionUid(command, options);
        const workspaceId = this.resolveWorkspaceId(command, options);
        const outcome = await commandRun.stainlexCore.postman.push({
          startDirectory: commandRun.startDirectory,
          outputDirectory: options.out,
          collectionUid,
          workspaceId,
          apiUrl: options.apiUrl,
          apiKeyVariable: options.apiKeyEnv,
          apiKey: this.envService.resolvePostmanApiKey(options.apiKeyEnv),
          isPruning: options.prune,
          isDryRun: options.dryRun,
        });
        this.postmanPushReporterService.reportPush(
          outcome,
          globals.format,
          options.dryRun,
          globals,
        );
      });
  }

  /**
   * Reads the collection UID: `--collection`, else `POSTMAN_COLLECTION_UID`; either one empty counts as unset.
   *
   * @param command - the command, which reports the usage error.
   * @param options - the flags.
   * @returns the UID, or `null` under `--create` when neither is set.
   * @throws CommanderError, a usage error (exit `2`, `stainlex.postmanCollection`), when neither is set without
   *   `--create`.
   */
  private resolveCollectionUid(
    command: Command,
    options: IPostmanPushCommandOptions,
  ): string | null {
    // An empty `--collection ""` counts as unset, as `EnvService` treats an empty variable.
    const flagUid = options.collection === '' ? undefined : options.collection;
    const collectionUid = flagUid ?? this.envService.resolvePostmanCollectionUid();
    if (collectionUid === null && !options.create) {
      command.error(
        'error: Name the collection to update with --collection <uid> or POSTMAN_COLLECTION_UID, or create one with --create --workspace <id>.',
        { exitCode: ExitCode.usage, code: 'stainlex.postmanCollection' },
      );
    }
    return collectionUid;
  }

  /**
   * Reads the workspace `--create` creates in.
   *
   * @param command - the command, which reports the usage error.
   * @param options - the flags.
   * @returns `--workspace` under `--create`, else `null`.
   * @throws CommanderError, a usage error (exit `2`, `stainlex.postmanWorkspace`), for `--create` without
   *   `--workspace`.
   */
  private resolveWorkspaceId(command: Command, options: IPostmanPushCommandOptions): string | null {
    if (!options.create) {
      return null;
    }
    if (options.workspace === undefined) {
      command.error(
        'error: --create needs --workspace <id>, the Postman workspace to create the collection in.',
        { exitCode: ExitCode.usage, code: 'stainlex.postmanWorkspace' },
      );
    }
    return options.workspace;
  }
}
