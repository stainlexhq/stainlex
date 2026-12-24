import {
  type IMethodModel,
  isPositionalArgument,
  type ISdkModel,
  ParameterLocation,
  ResponseKind,
  sharedResourceName,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { type IApiMdMethodOwner, UnwritableSdkModelException } from '@stainlex/writer-kit';

import { apiMdImportLineLimit } from '../constants/api-md-import.constant.js';
import type { IApiMdClassSource } from '../interfaces/i-api-md-class-source.js';
import {
  findPageItemClassName,
  findResponseClassName,
} from '../constants/method-responses.constant.js';
import { pythonTarget } from '../constants/python-target.constant.js';
import type { PythonLayoutService } from './python-layout.service.js';
import type { PythonNamingService } from './python-naming.service.js';

/**
 * What a method that returns no declared model resolves to, by response kind: a binary body is
 * `BinaryAPIResponse` (`A api.md:541@40155da`) and a text body `str` (`L api.md:312@a345491`), both
 * unlinked.
 */
const bodyResponseNames: ReadonlyMap<ResponseKind, string> = new Map([
  [ResponseKind.binary, 'BinaryAPIResponse'],
  [ResponseKind.text, 'str'],
]);

/**
 * Writes the Python SDK's `api.md` entries: the `Types:` import of a resource and the `<code>` line
 * of each method (F34).
 *
 * @remarks
 * The form is the observed one (`O api.md:1-27,60-62@b90fe1f`, `I api.md:1-12@12b6674`): a fenced
 * `from <package>.types import ...`, and one line per method that titles the HTTP verb and path,
 * links the resource file and the `**params` and return types' files. The path arguments are
 * positional (`O api.md:20@b90fe1f`) and the other arguments travel as `**params`. A paginated
 * method returns its sync page class of the item, linked to the item's file
 * (`SyncCursorPage[Account]`, `L api.md:41@a345491`; `SyncPage[Peer]`, `H api.md:42@9be4f05`).
 * An inline-object response's class is linked to its module (`O api.md:65@b90fe1f`, task 477).
 * A method that streams only when a param says so is shown by its non-streaming response, as A
 * shows `messages.create`; the writer refuses a stream no param switches on, so none reaches
 * here. A long `Types:` import is wrapped at `apiMdImportLineLimit`.
 */
export class PythonApiMdLineService {
  /**
   * @param pythonLayoutService - names the files of the types and of the resource's package, and
   *   the path arguments (`listWrittenParameters`).
   * @param pythonNamingService - names the method and the types.
   */
  constructor(
    private readonly pythonLayoutService: PythonLayoutService,
    private readonly pythonNamingService: PythonNamingService,
  ) {}

  /**
   * Lists the resources that declare written models but are no written resource, such as I's
   * `ilgs.v1`, whose models `api.md` lists in a group of its own (`I api.md:65-88@12b6674`, task 481),
   * and `$shared`, which O titles `Shared Types` with no `Types:` label
   * (`O api.md:1-5@b90fe1f`, follow-up 481-S; `PythonLanguageProfile.apiMdSharedGroupHeading`).
   *
   * @param model - the SDK model.
   * @returns the resource paths, in the order their first model comes.
   */
  listModelOnlyResourcePaths(model: ISdkModel): Array<readonly string[]> {
    const writtenPaths = new Set(
      this.pythonLayoutService.listWrittenResources(model).map(({ names }) => names.join('.')),
    );
    const paths = new Map<string, readonly string[]>();
    for (const { resourcePath } of this.pythonLayoutService.listWrittenModels(model)) {
      const key = resourcePath.join('.');
      if (!writtenPaths.has(key) && !paths.has(key)) {
        paths.set(key, resourcePath);
      }
    }
    return [...paths.values()];
  }

  /**
   * Names a models-only resource for `api.md`, relative to the package: `types/<names>/__init__.py`,
   * the `types/` package its models are written in when it sets `standalone_api` (I's `ilgs.v1`).
   * `renderTypes` reads the package from the models themselves, so the path only identifies the
   * resource.
   *
   * @param resourcePath - the resource's snake_case names from the top.
   * @returns the path.
   */
  toModelOnlyFilePath(resourcePath: readonly string[]): string {
    return `types/${resourcePath.join('/')}/__init__.py`;
  }

  /**
   * Writes the fenced import of a resource's types, from the resource's `types/` package
   * (`from isaacus.types.classifications.universal import ...`, `I api.md:20@12b6674`), or from the
   * package a models-only resource's models are written in (`from isaacus.types.ilgs.v1 import (`,
   * `I api.md:72@12b6674`).
   *
   * @param filePath - the resource's file, `src/<package>/resources/<name>.py`, or a models-only
   *   resource's `toModelOnlyFilePath`.
   * @param typeNames - the types' names.
   * @param model - the SDK model, whose layout names the `types/` package.
   * @returns the fence's lines; none when there is no type.
   */
  renderTypes(filePath: string, typeNames: readonly string[], model: ISdkModel): string[] {
    if (typeNames.length === 0) {
      return [];
    }
    const typesModule = [
      this.pythonLayoutService.requirePackageName(model),
      ...this.requireTypesDirectory(filePath, model),
    ].join('.');
    const line = `from ${typesModule} import ${typeNames.join(', ')}`;
    const importLines =
      line.length > apiMdImportLineLimit
        ? [`from ${typesModule} import (`, ...typeNames.map((name) => `    ${name},`), ')']
        : [line];
    return ['```python', ...importLines, '```'];
  }

  /**
   * Writes the entry of one HTTP method.
   *
   * @param method - the method.
   * @param owner - the client path to the method and the file that holds it.
   * @param model - the SDK model.
   * @returns the line.
   */
  renderMethodLine(method: IMethodModel, owner: IApiMdMethodOwner, model: ISdkModel): string {
    const parameters = this.pythonLayoutService.listWrittenParameters(method);
    const positional = parameters.filter(isPositionalArgument).map(({ name }) => name);
    // A keyword path parameter follows a bare `*` (`A api.md:581,583@40155da`).
    const pathKeywords = parameters
      .filter(({ isPositional, location }) => !isPositional && location === ParameterLocation.path)
      .map(({ name }) => name);
    const keywordMarker = pathKeywords.length === 0 ? [] : ['\\*'];
    const paramsTypeName = this.pythonLayoutService.findParamsTypeName(
      method,
      this.pythonLayoutService.mapWrittenModels(model),
    );
    const paramsLink =
      paramsTypeName === null
        ? []
        : [
            `\\*\\*<a href="${this.pythonLayoutService.toModuleFilePath(
              model,
              this.pythonLayoutService.toMethodParamsModulePath(
                this.requireTypesDirectory(owner.filePath, model),
                paramsTypeName,
                model.casing,
              ),
            )}">params</a>`,
          ];
    const name = this.pythonNamingService.toMemberName(method.name);
    const returnType = this.renderReturnType(method, model, owner.filePath);
    return `- <code title="${method.httpMethod} ${method.path}">${owner.clientPath}.<a href="./${owner.filePath}">${name}</a>(${[...positional, ...keywordMarker, ...pathKeywords, ...paramsLink].join(', ')}) -> ${returnType}</code>`;
  }

  /**
   * Finds the `types/` package of the written resource a file holds (`PythonLayoutService`), or of
   * the models-only resource it names: the package its first model is written in, or `types` for
   * `$shared`, whose models `types/__init__.py` re-exports (`from onebusaway.types import References`,
   * `O api.md:3-5@b90fe1f`). Python lists no client method and no webhook-unwrap method in `api.md`.
   *
   * @param filePath - the resource's file.
   * @param model - the SDK model.
   * @returns the package, as segments from the package root.
   * @throws UnwritableSdkModelException, as an internal guard, for a file no written resource has.
   */
  private requireTypesDirectory(filePath: string, model: ISdkModel): readonly string[] {
    const location = this.pythonLayoutService
      .listWrittenResources(model)
      .find((candidate) => candidate.filePath === filePath);
    if (location !== undefined) {
      return location.typesDirectory;
    }
    const modelOnly = this.pythonLayoutService
      .listWrittenModels(model)
      .find(({ resourcePath }) => this.toModelOnlyFilePath(resourcePath) === filePath);
    if (modelOnly?.resourcePath[0] === sharedResourceName) {
      return ['types'];
    }
    if (modelOnly !== undefined) {
      return this.pythonLayoutService.toModelModulePath(modelOnly, model.casing).slice(0, -1);
    }
    throw new UnwritableSdkModelException(
      pythonTarget,
      `the types of ${filePath}`,
      'api.md names the types of a written resource',
    );
  }

  /**
   * Links a class of the method's own `types/` module, an inline object's or an inline page
   * item's: the link holds the whole return type, as A links `SyncPageCursor[SkillListResponse]` to
   * `skill_list_response.py` (`A api.md:562@40155da`).
   *
   * @param className - the class.
   * @param source - the SDK model, and the method's resource file, whose `types/` package holds it.
   * @param text - the link's text: the class, or the page of it.
   * @returns the link, as HTML.
   */
  private renderClassLink(className: string, source: IApiMdClassSource, text: string): string {
    const { model, filePath } = source;
    const modulePath = this.pythonLayoutService.toMethodResponseModulePath(
      this.requireTypesDirectory(filePath, model),
      className,
      model.casing,
    );
    const classPath = this.pythonLayoutService.toModuleFilePath(model, modulePath);
    return `<a href="./${classPath}">${text}</a>`;
  }

  /**
   * Writes what a method resolves to: a page of its item, the binary or text body, an inline
   * object's class or a declared model, each class linked to its file; `None` for any other
   * response.
   *
   * @param method - the method.
   * @param model - the SDK model.
   * @param filePath - the method's resource file, whose `types/` package holds a response class.
   * @returns the return type, as the HTML of the line.
   */
  private renderReturnType(method: IMethodModel, model: ISdkModel, filePath: string): string {
    const itemClassName = findPageItemClassName(method);
    if (method.pagination !== null) {
      const { itemType, schemeName } = method.pagination;
      const pageClass = this.pythonNamingService.toSyncPageClassName(
        this.pythonNamingService.toTypeName(schemeName, model.casing),
      );
      return itemClassName === null
        ? this.renderModelLink(itemType, model, (name) => `${pageClass}[${name}]`)
        : this.renderClassLink(
            itemClassName,
            { model, filePath },
            `${pageClass}[${itemClassName}]`,
          );
    }
    const className = findResponseClassName(method);
    if (className !== null) {
      return this.renderClassLink(className, { model, filePath }, className);
    }
    return (
      bodyResponseNames.get(method.responseKind) ??
      this.renderModelLink(method.responseType, model, (name) => name)
    );
  }

  /**
   * Writes a declared model as a link to its file, wrapped by the caller's form.
   *
   * @param reference - the type reference: a model, or anything else, which has no file.
   * @param model - the SDK model.
   * @param toText - writes the link's text from the model's name, such as `SyncPage[Peer]`.
   * @returns the link, or `None` for a reference that is no model, or the bare text for a model
   *   the writer does not write.
   */
  private renderModelLink(
    reference: TypeReference | null,
    model: ISdkModel,
    toText: (name: string) => string,
  ): string {
    if (reference?.kind !== TypeReferenceKind.model) {
      return 'None';
    }
    const definition = this.pythonLayoutService
      .listWrittenModels(model)
      .find(({ name }) => name === reference.name);
    if (definition === undefined) {
      return toText(reference.name);
    }
    const filePath = this.pythonLayoutService.toModuleFilePath(
      model,
      this.pythonLayoutService.toModelModulePath(definition, model.casing),
    );
    return `<a href="./${filePath}">${toText(reference.name)}</a>`;
  }
}
