import {
  GeneratedTypeKind,
  type IGeneratedDeclaration,
  type IGeneratedMember,
  type IGeneratedMethod,
  type IOutputFile,
} from '@stainlex/writer-kit';
import ts from 'typescript';

import type { ITypeScriptSourceIndex } from '../interfaces/i-typescript-source-index.js';
import { toOneLine, type TypeScriptTypeReaderService } from './typescript-type-reader.service.js';

/**
 * Reads the methods and types an SDK's own TypeScript source declares (F45, M20 task 1570).
 *
 * @remarks
 * Parsed without type checking: the writer has just written the source, and every name in it is one
 * the writer declares or imports from the runtime.
 */
export class TypeScriptSourceReaderService {
  /**
   * @param typeScriptTypeReaderService - reads each type.
   */
  constructor(private readonly typeScriptTypeReaderService: TypeScriptTypeReaderService) {}

  /**
   * Reads the files.
   *
   * @param files - the SDK's source files.
   * @returns their named types and class methods, by file.
   */
  read(files: readonly IOutputFile[]): ITypeScriptSourceIndex {
    const declarations = new Map<string, Map<string, IGeneratedDeclaration>>();
    const methods = new Map<string, Map<string, IGeneratedMethod>>();
    for (const { path, content } of files) {
      const { statements } = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true);
      declarations.set(
        path,
        new Map(
          this.readDeclarations(statements, path, '').map((declaration) => [
            declaration.name,
            declaration,
          ]),
        ),
      );
      methods.set(path, this.readMethods(statements, path));
    }
    return { declarations, methods };
  }

  /** Reads the interfaces and aliases of a file or a namespace, and the namespaces in it. */
  private readDeclarations(
    statements: readonly ts.Statement[],
    scope: string,
    namespace: string,
  ): IGeneratedDeclaration[] {
    return statements.flatMap((statement): IGeneratedDeclaration[] => {
      if (ts.isInterfaceDeclaration(statement)) {
        return [this.readInterface(statement, scope, namespace)];
      }
      if (ts.isTypeAliasDeclaration(statement)) {
        const name = `${namespace}${statement.name.text}`;
        const type = this.typeScriptTypeReaderService.readType(statement.type);
        const text = `type ${statement.name.text} = ${type.text}`;
        return [{ name, scope, text, heritage: [], members: [], type, constants: [] }];
      }
      return ts.isModuleDeclaration(statement) &&
        statement.body !== undefined &&
        ts.isModuleBlock(statement.body)
        ? this.readDeclarations(
            statement.body.statements,
            scope,
            `${namespace}${statement.name.text}.`,
          )
        : [];
    });
  }

  /** Reads an interface: what it extends and its properties. */
  private readInterface(
    statement: ts.InterfaceDeclaration,
    scope: string,
    namespace: string,
  ): IGeneratedDeclaration {
    const heritage = (statement.heritageClauses ?? []).flatMap(({ types }) =>
      types.map(({ expression }) => {
        const name = expression.getText();
        const kind = GeneratedTypeKind.reference;
        return { kind, name, text: name, literal: null, parts: [], members: [] };
      }),
    );
    return {
      name: `${namespace}${statement.name.text}`,
      scope,
      text: `interface ${statement.name.text}`,
      heritage,
      members: this.typeScriptTypeReaderService.readMembers(statement.members),
      type: null,
      constants: [],
    };
  }

  /** Reads each class's methods; an overloaded one by the declaration that has the body. */
  private readMethods(
    statements: readonly ts.Statement[],
    scope: string,
  ): Map<string, IGeneratedMethod> {
    const methods = new Map<string, IGeneratedMethod>();
    for (const declaration of statements.filter(ts.isClassDeclaration)) {
      for (const member of declaration.members.filter(ts.isMethodDeclaration)) {
        const method = this.readMethod(member, scope);
        if (method !== null) {
          methods.set(`${declaration.name?.text ?? ''}.${method.name}`, method);
        }
      }
    }
    return methods;
  }

  /** Reads a method's signature, or `null` for an overload, which has no body. */
  private readMethod(member: ts.MethodDeclaration, scope: string): IGeneratedMethod | null {
    const { body, name, type, parameters } = member;
    if (body === undefined || type === undefined) {
      return null;
    }
    return {
      name: name.getText(),
      scope,
      text: toOneLine(member.getText().slice(0, body.getStart() - member.getStart())),
      parameters: parameters.flatMap((parameter) => this.readParameter(parameter)),
      returns: [this.typeScriptTypeReaderService.readType(type)],
    };
  }

  /** Reads an argument, optional when it is marked so or has a default. */
  private readParameter({
    name,
    type,
    questionToken,
    initializer,
  }: ts.ParameterDeclaration): IGeneratedMember[] {
    return type === undefined
      ? []
      : [
          this.typeScriptTypeReaderService.toMember(name, type, {
            isMarkedOptional: questionToken !== undefined,
            hasDefault: initializer !== undefined,
          }),
        ];
  }
}
