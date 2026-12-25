import {
  type IMethodModel,
  type ISdkModel,
  RequestEncoding,
  ResponseKind,
} from '@stainlex/sdk-model';
import { type GoNamingService, GoSurface, type IGoNamingContext } from '@stainlex/target-go/naming';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';

import { toCommandName, toGroupName } from '../constants/cli-command-name.constant.js';
import { listNameCollisions } from '../constants/cli-name-collision.constant.js';
import { reservedFileStems, reservedGoVariables } from '../constants/cli-runtime-names.constant.js';
import { cliTarget } from '../constants/cli-target.constant.js';
import { toHandlerName } from '../constants/cli-resource-source.constant.js';
import { listCliResources, listCommandMethods } from '../constants/cli-written-scope.constant.js';
import { CliBodyKind } from '../enums/cli-body-kind.enum.js';
import { CliHandlerKind } from '../enums/cli-handler-kind.enum.js';
import type { ICliCommandGroup } from '../interfaces/i-cli-command-group.js';
import type { ICliCommandLeaf } from '../interfaces/i-cli-command-leaf.js';
import type { ICliCommandTree } from '../interfaces/i-cli-command-tree.js';

/** The word a `$client` command's variable starts with, so it never hides an import or a builtin. */
const clientVariablePrefix = 'client';

/** The responses the Go SDK hands over unread, which a command writes out as they are. */
const rawResponseKinds: readonly ResponseKind[] = [ResponseKind.binary, ResponseKind.text];

/** The body kind of each request encoding a command sends. */
const bodyKindByEncoding: ReadonlyMap<RequestEncoding, CliBodyKind> = new Map([
  [RequestEncoding.json, CliBodyKind.applicationJson],
  [RequestEncoding.multipart, CliBodyKind.multipartFormEncoded],
  [RequestEncoding.formUrlEncoded, CliBodyKind.formUrlEncoded],
  [RequestEncoding.binary, CliBodyKind.applicationOctetStream],
]);

/**
 * Builds the CLI's commands from the SDK model (F30, M10 task 794; design §3.1): what `cmd.go`, the
 * resource files and their tests are written from.
 *
 * @remarks
 * - A method becomes a command unless the config leaves it out of the CLI or the Go SDK, or
 *   `CliShapeFinder` warns that no command can call it. A resource with no command has no group.
 * - Order is the config's: each resource, then its sub-resources, depth first, so the output is the
 *   same on every run (P3).
 * - Names the user types come from the config; Go names come from the Go target's namer, so a command
 *   calls the services the Go SDK declares.
 */
export class CliCommandTreeService {
  /**
   * @param goNamingService - names the services, files and variables as the Go target does.
   */
  constructor(private readonly goNamingService: GoNamingService) {}

  /**
   * Builds the tree.
   *
   * @param model - the SDK model, as the Go target names it.
   * @param namingContext - its casing and the Go surface the SDK is written with.
   * @returns the commands.
   * @throws UnwritableSdkModelException, as an internal guard, when two commands or groups have one
   *   name, which `CliShapeFinder` reports first as `CLI/CommandNameCollision`.
   */
  buildTree(model: ISdkModel, namingContext: IGoNamingContext): ICliCommandTree {
    const [collision] = listNameCollisions(model);
    if (collision !== undefined) {
      const { commandName, firstConfigPath, secondConfigPath } = collision;
      throw new UnwritableSdkModelException(
        cliTarget,
        `the command ${commandName}`,
        `${firstConfigPath} and ${secondConfigPath} both give it`,
      );
    }
    const usedVariables = new Set(reservedGoVariables);
    const usedStems = new Set(reservedFileStems);
    const toLeaves = (
      methods: readonly IMethodModel[],
      resourcePath: readonly string[],
    ): ICliCommandLeaf[] =>
      methods.map((method) => ({
        name: toCommandName(method.name),
        goVariable: this.takeGoVariable(method, resourcePath, namingContext, usedVariables),
        handlerKind: this.selectHandlerKind(method, namingContext.surface),
        method,
        serviceChain: resourcePath.map((name) =>
          this.goNamingService.toExportedName(name, namingContext),
        ),
        bodyKind: this.selectBodyKind(method),
      }));
    return {
      clientCommands: toLeaves(listCommandMethods(model.client.methods), []),
      groups: listCliResources(model.resources)
        .filter(({ commandMethods }) => commandMethods.length > 0)
        .map(({ commandMethods, resourcePath }): ICliCommandGroup => ({
          name: toGroupName(resourcePath),
          fileStem: this.takeFileStem(resourcePath, namingContext, usedStems),
          resourcePath,
          leaves: toLeaves(commandMethods, resourcePath),
        })),
    };
  }

  /**
   * Names a command's variable, `<resourcePath><Method>` in camelCase (M10 appendix A.9), and takes it:
   * a name already taken gets the first free number from 2, since a sub-resource and a method can
   * join to one name (`accounts.cards` `list`, `accounts` `cards_list`). Its handler's name is taken with
   * it, which a resource named `handle` could repeat.
   */
  private takeGoVariable(
    method: IMethodModel,
    resourcePath: readonly string[],
    namingContext: IGoNamingContext,
    usedVariables: Set<string>,
  ): string {
    const path = resourcePath.length === 0 ? [clientVariablePrefix] : resourcePath;
    const variable = this.goNamingService.toLocalName(
      [...path, method.name].join('_'),
      namingContext,
    );
    let candidate = variable;
    for (
      let suffix = 2;
      usedVariables.has(candidate) || usedVariables.has(toHandlerName(candidate));
      suffix += 1
    ) {
      candidate = `${variable}${String(suffix)}`;
    }
    usedVariables.add(candidate).add(toHandlerName(candidate));
    return candidate;
  }

  /**
   * Names a resource's file and takes the name: the Go SDK's, in lower case, so two resources never share
   * a file on a file system that ignores case (`foo_bar` and `foobar` are both `foobar`). A name the
   * fixed runtime or an earlier resource has takes a trailing `_`, then `_2` and so on: no resource's
   * Go name has a `_`, so the result is always new.
   */
  private takeFileStem(
    resourcePath: readonly string[],
    namingContext: IGoNamingContext,
    usedStems: Set<string>,
  ): string {
    const stem = this.goNamingService
      .toResourceTypePrefix(resourcePath, namingContext)
      .toLowerCase();
    let candidate = stem;
    for (let suffix = 1; usedStems.has(candidate); suffix += 1) {
      candidate = suffix === 1 ? `${stem}_` : `${stem}_${String(suffix)}`;
    }
    usedStems.add(candidate);
    return candidate;
  }

  /**
   * Picks a command's handler. A `text/event-stream` response with no `streaming` block streams on v2
   * and is a file on v1, as the Go writer writes each surface.
   */
  private selectHandlerKind(method: IMethodModel, surface: GoSurface): CliHandlerKind {
    const isStreamed =
      method.streaming !== null ||
      (surface === GoSurface.v2 && method.unconfiguredEventStream !== null);
    if (isStreamed) {
      return CliHandlerKind.streaming;
    }
    if (method.pagination !== null) {
      return CliHandlerKind.paginated;
    }
    return rawResponseKinds.includes(method.responseKind)
      ? CliHandlerKind.binaryResponse
      : CliHandlerKind.plain;
  }

  /**
   * Picks how a command sends its body.
   *
   * @throws UnwritableSdkModelException, as an internal guard, for an encoding `findUnsupportedKind`
   *   leaves out.
   */
  private selectBodyKind({ name, requestEncoding }: IMethodModel): CliBodyKind {
    if (requestEncoding === null) {
      return CliBodyKind.emptyBody;
    }
    const bodyKind = bodyKindByEncoding.get(requestEncoding);
    if (bodyKind === undefined) {
      throw new UnwritableSdkModelException(
        cliTarget,
        `the body of ${name}`,
        `no command sends a ${requestEncoding} body`,
      );
    }
    return bodyKind;
  }
}
