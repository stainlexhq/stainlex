import type {
  IGeneratedDeclaration,
  IGeneratedMember,
  IGeneratedMethod,
  IOutputFile,
} from '@stainlex/writer-kit';

import {
  splitOutsideBrackets,
  splitPythonStatements,
} from '../constants/python-source-text.constant.js';
import type { IPythonSourceIndex } from '../interfaces/i-python-source-index.js';
import type { IPythonStatement } from '../interfaces/i-python-statement.js';
import { type PythonTypeReaderService, readAlias } from './python-type-reader.service.js';

/** `class Name(Base, total=False):`. */
const classPattern = /^class (\w+)\((.*)\):$/;

/** What says a class's fields may be left out unless they are `Required`. */
const typedDictPattern = /\bTypedDict\b|\btotal=False\b/;

/** `Name: TypeAlias = T`, or the `Name = Union[…]` of a streaming split. */
const aliasPattern = /^(\w+)(?:: TypeAlias)? = (.+)$/;

/** `name: T = default`, a field of a class. */
const fieldPattern = /^(\w+): (.+)$/;

/** `def name(self, …) -> T:`, with an overload's `...` after it. */
const methodPattern = /^def (\w+)\((.*)\) -> (.+):( \.\.\.)?$/;

/** An import of names from a module of the package: the module's own name, then the names. */
const packageImportPattern = /^from \.[\w.]*?(\w+) import (.+)$/;

/** The arguments that are the request's options, which no page documents. */
export const requestOptionArguments: readonly string[] = [
  'extra_headers',
  'extra_query',
  'extra_body',
  'timeout',
];

/**
 * Reads the methods and types an SDK's own Python source declares (F45, M20 task 1570).
 *
 * @remarks
 * Reads the statements the writer writes, not Python at large: a class with annotated fields, a type
 * alias, a method with an annotated signature. The async twin of a class is another class, which no
 * lookup asks for, and `async def` is not read.
 */
export class PythonSourceReaderService {
  /**
   * @param pythonTypeReaderService - reads each annotation.
   */
  constructor(private readonly pythonTypeReaderService: PythonTypeReaderService) {}

  /**
   * Reads the files.
   *
   * @param files - the SDK's modules.
   * @returns their classes, aliases and methods, by file.
   */
  read(files: readonly IOutputFile[]): IPythonSourceIndex {
    const declarations = new Map<string, Map<string, IGeneratedDeclaration>>();
    const methods = new Map<string, Map<string, IGeneratedMethod>>();
    for (const { path, content } of files) {
      const fileDeclarations = new Map<string, IGeneratedDeclaration>();
      const fileMethods = new Map<string, IGeneratedMethod>();
      for (const [header, ...body] of groupBlocks(splitPythonStatements(content))) {
        const declaration = this.readDeclaration(header, body, path);
        if (declaration !== null) {
          fileDeclarations.set(declaration.name, declaration);
        }
        for (const method of this.readMethods(body, path)) {
          fileMethods.set(`${declaration?.name ?? ''}.${method.name}`, method);
        }
      }
      declarations.set(path, fileDeclarations);
      methods.set(path, fileMethods);
    }
    const importedNames = new Map(
      files.map(({ path, content }) => [path, readRenamedImports(content)]),
    );
    return { declarations, importedNames, methods };
  }

  /** Reads a class or a type alias; `null` for any other statement. */
  private readDeclaration(
    { text }: IPythonStatement,
    body: readonly IPythonStatement[],
    scope: string,
  ): IGeneratedDeclaration | null {
    const [, className, baseText = ''] = classPattern.exec(text) ?? [];
    if (className !== undefined) {
      const bases = splitOutsideBrackets(baseText, ',').filter((base) => !base.includes('='));
      return {
        name: className,
        scope,
        text: text.slice(0, -1),
        heritage: bases.map((base) => this.pythonTypeReaderService.readType(base)),
        members: body.flatMap(
          (statement) => this.readField(statement, typedDictPattern.test(baseText)) ?? [],
        ),
        type: null,
        constants: [],
      };
    }
    const [, aliasName, aliasText = ''] = aliasPattern.exec(text) ?? [];
    if (aliasName === undefined || aliasName.startsWith('__')) {
      return null;
    }
    const type = this.pythonTypeReaderService.readType(aliasText);
    return { name: aliasName, scope, text, heritage: [], members: [], type, constants: [] };
  }

  /**
   * Reads a field of a class: a model's is optional when it has a default, a `TypedDict`'s unless it
   * is `Required`.
   */
  private readField({ text }: IPythonStatement, isTypedDict: boolean): IGeneratedMember | null {
    const [, name, annotation = '', defaultText = ''] = splitField(text);
    if (name === undefined) {
      return null;
    }
    const { type, alias, isMarkedRequired } =
      this.pythonTypeReaderService.readFieldType(annotation);
    const wireName = alias ?? readAlias(defaultText) ?? name;
    const isOptional = isTypedDict ? !isMarkedRequired : isDefaultGiven(defaultText);
    return { name, wireName, type, isOptional, text: `${name}: ${annotation}` };
  }

  /** Reads a class's methods; an overloaded one by its implementation, which comes last. */
  private readMethods(body: readonly IPythonStatement[], scope: string): IGeneratedMethod[] {
    return body.flatMap(({ text }) => {
      const [, name, argumentText = '', returnText = '', overloadMark] =
        methodPattern.exec(text) ?? [];
      if (name === undefined || overloadMark !== undefined) {
        return [];
      }
      const parameters = splitOutsideBrackets(argumentText, ',')
        .filter((argument) => argument !== 'self' && argument !== '*')
        .map((argument) => this.readArgument(argument));
      const returns = [this.pythonTypeReaderService.readType(returnText)];
      return [{ name, scope, text: text.slice(0, -1), parameters, returns }];
    });
  }

  /** Reads an argument, optional when it has a default. */
  private readArgument(argument: string): IGeneratedMember {
    const [declaration = '', defaultText] = splitOutsideBrackets(argument, ' = ');
    const [name = '', annotation = ''] = splitOutsideBrackets(declaration, ': ');
    const { type } = this.pythonTypeReaderService.readFieldType(annotation);
    const isOptional = defaultText !== undefined;
    return { name, wireName: name, type, isOptional, text: declaration };
  }
}

/**
 * Reads the classes a module imports from a package module under another name.
 *
 * @param content - the module.
 * @returns each such name with the class it stands for, such as `StatusModel` and `status.Status`.
 */
function readRenamedImports(content: string): ReadonlyMap<string, string> {
  return new Map(
    splitPythonStatements(content).flatMap(({ text }): Array<[string, string]> => {
      const [, moduleName = '', names = ''] = packageImportPattern.exec(text) ?? [];
      return names.split(/[(),]/u).flatMap((entry): Array<[string, string]> => {
        const [className = '', importedName = className] = entry.trim().split(' as ');
        return importedName === className ? [] : [[importedName, `${moduleName}.${className}`]];
      });
    }),
  );
}

/** Groups the statements of a module: each one at the margin, then the class body under it. */
function groupBlocks(
  statements: readonly IPythonStatement[],
): Array<[IPythonStatement, ...IPythonStatement[]]> {
  const blocks: Array<[IPythonStatement, ...IPythonStatement[]]> = [];
  for (const statement of statements) {
    if (statement.indent === 0) {
      blocks.push([statement]);
    } else if (statement.indent === 4) {
      blocks.at(-1)?.push(statement);
    }
  }
  return blocks;
}

/** Whether a model field's right-hand side, `''` for none, gives a default: `None` or `FieldInfo`'s. */
function isDefaultGiven(text: string): boolean {
  return text !== '' && (!text.startsWith('FieldInfo(') || text.includes('default='));
}

/** Splits a field's line into its name, its annotation and its default, `''` for none. */
function splitField(text: string): string[] {
  const [, name, rest] = fieldPattern.exec(text) ?? [];
  return name === undefined || rest === undefined
    ? []
    : [text, name, ...splitOutsideBrackets(rest, ' = ')];
}
