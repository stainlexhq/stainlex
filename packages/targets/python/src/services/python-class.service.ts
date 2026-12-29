import {
  type IObjectTypeReference,
  type IPropertyModel,
  type IUnionTypeReference,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';

import {
  renderClassDocstring,
  renderFieldDocstring,
} from '../constants/python-docstring.constant.js';
import { isDatetimeModuleUsed } from '../constants/date-types.constant.js';
import { findFormattedValue, toAliasedAnnotation } from '../constants/formatted-param.constant.js';
import { isWritablePythonName } from '../constants/python-identifier.constant.js';
import { toLibraryName } from '../constants/python-model-import.constant.js';
import { pythonImports } from '../constants/python-imports.constant.js';
import { pythonTarget } from '../constants/python-target.constant.js';
import { orderRequestFields } from '../constants/request-field-order.constant.js';
import { toNameClashRefusal } from '../constants/unwritable-shape-rules.constant.js';
import { PythonTypeSide } from '../enums/python-type-side.enum.js';
import { pythonTypeRefusalRows as typeRows } from '../constants/python-type-refusal-rows.constant.js';
import type { IPythonAnnotation } from '../interfaces/i-python-annotation.js';
import type { IPythonClassHeader } from '../interfaces/i-python-class-header.js';
import type { IPythonCodeBlock } from '../interfaces/i-python-code-block.js';
import type { IPythonField } from '../interfaces/i-python-field.js';
import type { IPythonNameScope } from '../interfaces/i-python-name-scope.js';
import type { IPythonNestedClasses } from '../interfaces/i-python-nested-classes.js';
import type { IPythonTypeScope } from '../interfaces/i-python-type-scope.js';
import type { PythonAnnotationService } from './python-annotation.service.js';
import type { PythonNamingService } from './python-naming.service.js';

/**
 * Writes a class of the `types/` package: a Pydantic model's or a `TypedDict`'s fields, and the
 * classes of the inline objects it holds.
 *
 * @remarks
 * The field forms are the observed ones (`wiki/03-stainless-reference/python-output-observed-v1.md`,
 * topic 5):
 * - a model field is `name: T` when required and `name: Optional[T] = None` when not, or when it is
 *   nullable (`A types/message.py:24,78@40155da`, a required nullable field); a wire name
 *   Python casing changes is kept as `FieldInfo(alias="wireName")`, with `default=None` when
 *   optional (`O types/vehicles_for_agency_list_response.py:51@b90fe1f`,
 *   `O types/agency_retrieve_response.py:27@b90fe1f`);
 * - a params field is `name: Required[T]` when required and `name: T` when not, in a
 *   `TypedDict(total=False)`; a renamed one is `Annotated[T, PropertyInfo(alias="wireName")]`
 *   inside the `Required` (`O types/arrival_and_departure_retrieve_params.py:13-21@b90fe1f`);
 * - fields are separated by a blank line; a field with a description has its docstring on the
 *   lines after it, and a class with one opens with its docstring and a blank line
 *   (`O types/vehicles_for_agency_list_response.py:28-35@b90fe1f`), laid out by
 *   `renderFieldDocstring` and `renderClassDocstring`. A class with a docstring and no field keeps
 *   its `pass` (UNCONFIRMED: no observed class is empty).
 * - Required fields come first, then the others (`O types/agency_retrieve_response.py:15-33@b90fe1f`
 *   against its spec's alphabetical `Agency`; `A types/completion_create_params.py:26-101@40155da`).
 *   A params class orders each group alphabetically (`orderRequestFields`, M7 parity round 1:
 *   lumaai's hash-matched spec shows it), or in spec order under `settings.sort_schema_properties:
 *   false`, as I keeps it (`I types/reranking_create_params.py:13-65@12b6674`). A
 *   model keeps the order its properties come in within each group, which the SDK model sorts
 *   (`applySchemaPropertyOrder`, tasks 1329 and 1368: `id` first, then alphabetically, as H writes
 *   `types/deriver_status.py:10-40`, `types/workspace.py:11-18@9be4f05`), or spec order when
 *   `settings.sort_schema_properties` is `false`, as I keeps it.
 * - A class with no fields is `pass` (UNCONFIRMED: no observed class is empty).
 * - A model's write-only property is optional, as one type serves both sides (D79); a params class
 *   leaves out read-only properties (F19).
 */
export class PythonClassService {
  /**
   * @param pythonAnnotationService - writes each field's annotation and lists inline objects.
   * @param pythonNamingService - names fields and inline objects.
   */
  constructor(
    private readonly pythonAnnotationService: PythonAnnotationService,
    private readonly pythonNamingService: PythonNamingService,
  ) {}

  /**
   * Writes one class.
   *
   * @param header - the class name, what it extends and its docstring's text.
   * @param fields - its fields, in source order.
   * @param scope - the side the class is written for.
   * @returns the class and its imports.
   */
  renderClass(
    header: IPythonClassHeader,
    fields: readonly IPythonField[],
    scope: IPythonTypeScope,
  ): IPythonCodeBlock {
    const { name, base, description } = header;
    const ordered =
      scope.side === PythonTypeSide.params
        ? orderRequestFields(fields, scope.sortsRequestFields)
        : [
            ...fields.filter(({ isRequired }) => isRequired),
            ...fields.filter(({ isRequired }) => !isRequired),
          ];
    const renderedFields = ordered.map((field) => ({
      ...this.renderField(field, scope),
      docstring: this.renderFieldDocstringLines(field.description),
    }));
    const docstring = this.indentInClass(renderClassDocstring(description));
    return {
      lines: [
        `class ${name}(${base.text}):`,
        ...docstring,
        ...(docstring.length === 0 ? [] : ['']),
        ...(renderedFields.length === 0
          ? ['    pass']
          : renderedFields.flatMap(({ text, docstring: fieldDocstring }, index) => [
              ...(index === 0 ? [] : ['']),
              `    ${text}`,
              ...fieldDocstring,
            ])),
      ],
      imports: [...base.imports, ...renderedFields.flatMap(({ imports }) => imports)],
    };
  }

  /**
   * Gives a module's scope the names of the classes and aliases it declares for the inline objects its
   * types hold, so a declared model of such a name is imported beside them under another
   * (`PythonAnnotationService`), and says whether its dates are named through the `datetime` module
   * (`IPythonTypeScope.isDatetimeModuleUsed`).
   *
   * @param types - the types the module's root holds.
   * @param scope - the scope of the root.
   * @param fieldNames - the names of the root class's own fields, none for a root that is no class.
   * @returns the scope the root and its nested classes are written in.
   */
  toModuleScope(
    types: readonly TypeReference[],
    scope: IPythonTypeScope,
    fieldNames: readonly string[] = [],
  ): IPythonTypeScope {
    return {
      ...scope,
      nestedClassNames: this.listNestedNames(types),
      isDatetimeModuleUsed: isDatetimeModuleUsed(fieldNames, types),
    };
  }

  /**
   * Writes the classes of the inline objects a set of fields holds.
   *
   * @param fields - the fields.
   * @param scope - the side the classes are written for.
   * @returns the classes and union aliases, each after what it holds
   *   (`PythonAnnotationService.listNestedDeclarations`), with their `__all__` names in
   *   declaration-tree order.
   * @throws UnwritableSdkModelException as `renderNestedTypes` does.
   */
  renderNestedClasses(
    fields: readonly IPythonField[],
    scope: IPythonTypeScope,
  ): IPythonNestedClasses {
    return this.renderNestedTypes(
      fields.map(({ type }) => type),
      scope,
    );
  }

  /**
   * Writes the classes of the inline objects a set of types holds: a field's, or the type a model
   * aliases (task 480). An object with properties and a map is a `…Typed` class and a `TypeAlias` of
   * that class or a map under the object's own name, which `__all__` lists in place of the class
   * (`A types/tool_param.py:12-30@40155da`; the `Typed` class, the alias and `__all__` corroborated by
   * `A types/beta/beta_tool_param.py:11-27@40155da`). Between them, `set_pydantic_config` allows the
   * class's extra keys: that line follows `A types/tool_param.py:28@40155da` alone, as A's beta twin of
   * the same schema omits it, so when Stainless writes it is UNCONFIRMED. A model never reaches the
   * shape, as `PythonAnnotationService` refuses it outside a params type. A union a property holds
   * with an inline object variant is a `TypeAlias` of its variants under the property's path name
   * (`L types/generation.py:80-87,437-445@6360134`). Each declaration follows what it holds, in a
   * params module as in a model (`L types/generation_create_params.py:56-110@6360134`; M7 parity
   * round 3), as an alias must follow the classes it names.
   *
   * @param types - the types.
   * @param scope - the side the classes are written for.
   * @returns the classes, ordered as `renderNestedClasses` orders them.
   * @throws UnwritableSdkModelException for a `…Typed` name another class of the module has, or a
   *   nested name two declarations share, either of which would replace the other (P1;
   *   `toNameClashRefusal`), or for an object with properties and a map whose values hold an inline
   *   object of their own.
   */
  renderNestedTypes(
    types: readonly TypeReference[],
    scope: IPythonTypeScope,
  ): IPythonNestedClasses {
    const declarations = types.flatMap((type) =>
      this.pythonAnnotationService.listNestedDeclarations(type, true),
    );
    const names = this.listNestedNames(types);
    const sharedName = names.find((name, index) => names.indexOf(name) !== index);
    if (sharedName !== undefined) {
      throw new UnwritableSdkModelException(
        pythonTarget,
        scope.subject,
        `two nested types named ${sharedName}`,
        typeRows.nestedTypeNameTaken,
      );
    }
    const objects = declarations.filter(
      (declaration): declaration is IObjectTypeReference =>
        declaration.kind === TypeReferenceKind.object,
    );
    const typedNameScope: IPythonNameScope = {
      owner: 'types module',
      memberNames: names,
      importedNames: [],
      isPrivateNameTaken: false,
      isParameter: false,
      paramsModuleName: null,
    };
    const clash = objects
      .filter((object) => this.isTypedOrMap(object))
      .map((object) => toNameClashRefusal(this.toTypedName(object), typedNameScope))
      .find((check) => check !== undefined);
    if (clash !== undefined) {
      const { row, reason = row.reason } = clash;
      throw new UnwritableSdkModelException(pythonTarget, scope.subject, reason, row);
    }
    return {
      blocks: declarations.flatMap((declaration) =>
        declaration.kind === TypeReferenceKind.object
          ? this.renderNestedObject(declaration, scope)
          : [this.renderUnionAlias(declaration, scope)],
      ),
      names,
    };
  }

  /** Names the classes and aliases a module declares for its types' inline objects, in `__all__` order. */
  private listNestedNames(types: readonly TypeReference[]): string[] {
    return types
      .flatMap((type) => this.pythonAnnotationService.listNestedDeclarations(type, false))
      .map((declaration) => this.pythonNamingService.requireNestedName(declaration));
  }

  /** A union's `TypeAlias`: `<Name>: TypeAlias = <union>` (see `renderNestedTypes`). */
  private renderUnionAlias(union: IUnionTypeReference, scope: IPythonTypeScope): IPythonCodeBlock {
    const value = this.pythonAnnotationService.toUnionValueAnnotation(union, scope);
    return {
      lines: [`${this.pythonNamingService.requireNestedName(union)}: TypeAlias = ${value.text}`],
      imports: [pythonImports.typeAlias, ...value.imports],
    };
  }

  /**
   * Names what a class with no base of its own extends: `BaseModel` for a model
   * (`O types/agency_retrieve_response.py:14@b90fe1f`), `TypedDict, total=False` for a params type
   * (`O types/arrival_and_departure_retrieve_params.py:12@b90fe1f`).
   *
   * @param scope - the side.
   * @returns the base and its import.
   */
  toDefaultBase(scope: IPythonTypeScope): IPythonAnnotation {
    return scope.side === PythonTypeSide.model
      ? { text: 'BaseModel', imports: [pythonImports.baseModel] }
      : { text: 'TypedDict, total=False', imports: [pythonImports.typedDict] };
  }

  /**
   * Reads properties as fields of one side: those not excluded from Python, a params type leaving
   * out the read-only ones, a model writing the write-only ones optional.
   *
   * @param properties - a model's or an inline object's properties.
   * @param side - the side.
   * @returns the fields, in property order.
   */
  toFields(properties: readonly IPropertyModel[], side: PythonTypeSide): IPythonField[] {
    const isModelSide = side === PythonTypeSide.model;
    return properties
      .filter(({ excludedTargets }) => !excludedTargets.includes(pythonTarget))
      .filter(({ isReadOnly }) => isModelSide || !isReadOnly)
      .map((property) => ({
        name: property.wireName,
        wireName: property.wireName,
        type: property.type,
        isRequired: property.isRequired && !(isModelSide && property.isWriteOnly),
        location: null,
        description: property.description,
      }));
  }

  /**
   * Writes one field of a class, by side.
   *
   * @param field - the field.
   * @param scope - the side the class is written for.
   * @returns the field's line and its imports.
   * @throws UnwritableSdkModelException for a name Python casing does not make an identifier, or a
   *   type the writer does not write yet.
   */
  renderField(field: IPythonField, scope: IPythonTypeScope): IPythonAnnotation {
    if (scope.side === PythonTypeSide.model) {
      return this.renderModelField(field, scope);
    }
    const name = this.requireWritableMemberName(field, scope);
    const alias = name === field.wireName ? null : field.wireName;
    return this.renderParamsField(name, alias, field, scope);
  }

  /**
   * A model field: `name: T` when required and not nullable, else `name: Optional[T] = None`, a
   * nullable field defaulting to `None` even when required (`A types/message.py:24,78@40155da`,
   * `I types/ilgs/v1/segment.py:137@12b6674`); aliased through `FieldInfo`.
   */
  private renderModelField(field: IPythonField, scope: IPythonTypeScope): IPythonAnnotation {
    const annotation = this.pythonAnnotationService.toAnnotation(field.type, scope);
    const isOptional = !field.isRequired || field.type.isNullable;
    const optional = toLibraryName(pythonImports.optional, scope);
    const typed =
      isOptional && !field.type.isNullable
        ? {
            text: `${optional.text}[${annotation.text}]`,
            imports: [...optional.imports, ...annotation.imports],
          }
        : annotation;
    return this.renderModelMember(field, typed, isOptional, scope);
  }

  /**
   * Writes a model field's line from its finished annotation, with the model-field rule for its
   * name: `name: T`, or `name: T = None` when optional, and a wire name Python casing changes kept as
   * `FieldInfo(alias="wireName")`, with `default=None` when optional
   * (`O types/vehicles_for_agency_list_response.py:51@b90fe1f`). `pagination.py` writes its items and
   * holder fields through it too, with their own annotations (`List[_T]`, `Optional[<Holder>]`).
   *
   * @param field - the field: its name and wire name.
   * @param annotation - its annotation, `Optional[...]` already when it is optional.
   * @param isOptional - whether it defaults to `None`.
   * @param scope - the class's scope, which names the subject of a refusal.
   * @returns the field's line and its imports.
   * @throws UnwritableSdkModelException for a name Python casing does not make an identifier.
   */
  renderModelMember(
    field: IPythonField,
    annotation: IPythonAnnotation,
    isOptional: boolean,
    scope: IPythonTypeScope,
  ): IPythonAnnotation {
    const name = this.requireWritableMemberName(field, scope);
    const aliasText = name === field.wireName ? null : `alias=${JSON.stringify(field.wireName)}`;
    const aliasImports = aliasText === null ? [] : [pythonImports.fieldInfo];
    const requiredValue = aliasText === null ? '' : ` = FieldInfo(${aliasText})`;
    const optionalValue =
      aliasText === null ? ' = None' : ` = FieldInfo(${aliasText}, default=None)`;
    return {
      text: `${name}: ${annotation.text}${isOptional ? optionalValue : requiredValue}`,
      imports: [...annotation.imports, ...aliasImports],
    };
  }

  /**
   * A field's Python name.
   *
   * @throws UnwritableSdkModelException for a name Python casing does not make an identifier.
   */
  private requireWritableMemberName(field: IPythonField, scope: IPythonTypeScope): string {
    const name = this.pythonNamingService.toMemberName(field.name);
    if (!isWritablePythonName(name)) {
      throw new UnwritableSdkModelException(
        pythonTarget,
        scope.subject,
        `field ${field.wireName}: a name Python casing does not make an identifier`,
        typeRows.fieldName,
      );
    }
    return name;
  }

  /** A params field: `name: T`, or `name: Required[T]`, aliased through `PropertyInfo`. */
  private renderParamsField(
    name: string,
    alias: string | null,
    field: IPythonField,
    scope: IPythonTypeScope,
  ): IPythonAnnotation {
    const annotation = this.pythonAnnotationService.toAnnotation(field.type, scope);
    const typed =
      alias === null ? annotation : this.toAliasedParam(alias, field, annotation, scope);
    return field.isRequired
      ? {
          text: `${name}: Required[${typed.text}]`,
          imports: [pythonImports.required, ...typed.imports],
        }
      : { text: `${name}: ${typed.text}`, imports: typed.imports };
  }

  /**
   * A renamed params field's annotation: `Annotated[T, PropertyInfo(alias="x")]`, or, for a value
   * sent in a format, the one `PropertyInfo(alias="dateEnd", format="iso8601")`
   * (`CP types/radar/annotation_list_params.py:59,77@528eb8e8`, task 1322).
   *
   * @throws UnwritableSdkModelException for a union with a discriminator, already `Annotated`.
   */
  private toAliasedParam(
    alias: string,
    field: IPythonField,
    annotation: IPythonAnnotation,
    scope: IPythonTypeScope,
  ): IPythonAnnotation {
    const formatted = findFormattedValue(field.type, scope.side);
    if (formatted === null && annotation.text.startsWith('Annotated[')) {
      throw new UnwritableSdkModelException(
        pythonTarget,
        scope.subject,
        `param ${field.wireName}: an alias on a union with a discriminator`,
        typeRows.aliasOnDiscriminatedUnion,
      );
    }
    return toAliasedAnnotation(annotation, alias, formatted);
  }

  /** An inline object's statements: its class, or the three of an object with properties and a map. */
  private renderNestedObject(
    object: IObjectTypeReference,
    scope: IPythonTypeScope,
  ): IPythonCodeBlock[] {
    const base = this.toDefaultBase(scope);
    const fields = this.toFields(object.properties, scope.side);
    const name = this.pythonNamingService.requireNestedName(object);
    if (object.additionalProperties === null || !this.isTypedOrMap(object)) {
      return [this.renderClass({ name, base, description: object.description }, fields, scope)];
    }
    if (
      this.pythonAnnotationService.listNestedDeclarations(object.additionalProperties, false)
        .length > 0
    ) {
      throw new UnwritableSdkModelException(
        pythonTarget,
        scope.subject,
        typeRows.mapOfInlineObjects.reason,
        typeRows.mapOfInlineObjects,
      );
    }
    const typedName = this.toTypedName(object);
    const value = this.pythonAnnotationService.toAnnotation(object.additionalProperties, scope);
    const { setPydanticConfig, typeAlias, union, dict } = pythonImports;
    return [
      this.renderClass({ name: typedName, base, description: object.description }, fields, scope),
      {
        lines: [`set_pydantic_config(${typedName}, {"extra": "allow"})`],
        imports: [setPydanticConfig],
      },
      {
        lines: [`${name}: TypeAlias = Union[${typedName}, Dict[str, ${value.text}]]`],
        imports: [typeAlias, union, dict, ...value.imports],
      },
    ];
  }

  /**
   * Writes a field's docstring as the lines after the field in a class body (see the class
   * remarks), for a field the class writes itself or one written beside it, such as a streaming
   * discriminator (`A types/message_create_params.py:317-330@40155da`).
   *
   * @param description - the field's description, or `null`.
   * @returns the docstring's lines, indented, or none.
   */
  renderFieldDocstringLines(description: string | null): string[] {
    return this.indentInClass(renderFieldDocstring(description));
  }

  /** Docstring lines inside a class body: indented, a blank line left empty. */
  private indentInClass(lines: readonly string[]): string[] {
    return lines.map((line) => (line === '' ? '' : `    ${line}`));
  }

  /** Says whether an inline object has both properties and a map of extra ones. */
  private isTypedOrMap(object: IObjectTypeReference): boolean {
    return object.properties.length > 0 && object.additionalProperties !== null;
  }

  /** The class name of an object with properties and a map: its own name and `Typed`. */
  private toTypedName(object: IObjectTypeReference): string {
    return `${this.pythonNamingService.requireNestedName(object)}Typed`;
  }
}
