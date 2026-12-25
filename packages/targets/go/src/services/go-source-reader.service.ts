import { posix } from 'node:path';

import {
  GeneratedTypeKind,
  type IGeneratedDeclaration,
  type IGeneratedMember,
  type IGeneratedMethod,
  type IOutputFile,
} from '@stainlex/writer-kit';

import { findClosingBracket, splitGoList } from '../constants/go-source-text.constant.js';
import type { IGoSourceIndex } from '../interfaces/i-go-source-index.js';
import type { GoTypeReaderService } from './go-type-reader.service.js';

/** `type Name struct {`, `type Name = T` or `type Name T`. */
const typePattern = /^type (\w+) (?:=\s*)?(.+)$/;

/** A struct field with its tag: `Name  T  \`json:"name"\``. */
const fieldPattern = /^\t(\w+)\s+(\S.*?)\s+`([^`]*)`/;

/** One key of a field's tag: `json:"name,omitzero"`. */
const tagPattern = /(\w+):"((?:\\.|[^"\\])*)"/g;

/** The tag keys that name a field on the wire; `json:"-"` is no name. */
const wireTagKeys: readonly string[] = ['query', 'header', 'path', 'json', 'form'];

/** `func (r *AccountService) New(…) (…) {`. */
const methodPattern = /^func \(\w+ \*?(\w+)\) (\w+)(\(.*) \{$/;

/** An enum constant: `StatusOpen Status = "open"`. */
const constantPattern = /^\t(\w+)\s+([\w.]+)\s+= ("(?:\\.|[^"\\])*"|true|false|-?\d[\d.]*)/;

/** The field that holds a response's metadata, which is no field of the API. */
const metadataFieldName = 'JSON';

/**
 * Reads the methods and types an SDK's own Go source declares (F45, M20 task 1570).
 *
 * @remarks
 * Reads the lines the writer writes, which are gofmt's layout: a declaration starts at the margin,
 * and a field has its tag on its line. A field with no tag is an embedded runtime type, and `JSON` is
 * the response's metadata; neither is a field of the API.
 */
export class GoSourceReaderService {
  /**
   * @param goTypeReaderService - reads each type.
   */
  constructor(private readonly goTypeReaderService: GoTypeReaderService) {}

  /**
   * Reads the files.
   *
   * @param files - the SDK's Go files.
   * @returns their types, by package, and the methods of their services.
   */
  read(files: readonly IOutputFile[]): IGoSourceIndex {
    const declarations = new Map<string, Map<string, IGeneratedDeclaration>>();
    const methods = new Map<string, IGeneratedMethod>();
    for (const { path, content } of files) {
      const directory = posix.dirname(path) === '.' ? '' : posix.dirname(path);
      const inPackage = declarations.get(directory) ?? new Map<string, IGeneratedDeclaration>();
      declarations.set(directory, inPackage);
      const blocks = groupBlocks(content);
      const constants = blocks.flatMap(([, ...body]) => this.readConstants(body));
      for (const [header, ...body] of blocks) {
        const declaration = this.readDeclaration(header, body, directory);
        if (declaration !== null) {
          const own = constants.filter(({ type }) => type.parts[0]?.name === declaration.name);
          inPackage.set(declaration.name, { ...declaration, constants: own });
        }
        this.addMethod(header, directory, methods);
      }
    }
    return { declarations, methods };
  }

  /** Reads a type declaration; `null` for any other line. */
  private readDeclaration(
    header: string,
    body: readonly string[],
    scope: string,
  ): IGeneratedDeclaration | null {
    const [, name, definition = ''] = typePattern.exec(header) ?? [];
    if (name === undefined) {
      return null;
    }
    const base = { name, scope, heritage: [], members: [], type: null, constants: [] };
    if (definition.startsWith('struct')) {
      const members = body.flatMap((line) => this.readField(line) ?? []);
      return { ...base, text: `type ${name} struct`, members };
    }
    return definition.startsWith('interface')
      ? { ...base, text: `type ${name} interface` }
      : { ...base, text: header, type: this.goTypeReaderService.readType(definition) };
  }

  /** Reads a struct's field, or `null` for a line that declares none. */
  private readField(line: string): IGeneratedMember | null {
    const [, name = '', typeText = '', tag = ''] = fieldPattern.exec(line) ?? [];
    if (name === '' || name === metadataFieldName) {
      return null;
    }
    const tags = new Map([...tag.matchAll(tagPattern)].map(([, key, value]) => [key, value]));
    const wireNames = wireTagKeys.map((key) => tags.get(key)?.split(',')[0] ?? '');
    return {
      name,
      wireName: wireNames.find((wireName) => wireName !== '' && wireName !== '-') ?? name,
      type: this.goTypeReaderService.readType(typeText),
      isOptional: tags.get('api') !== 'required',
      text: `${name} ${typeText}`,
    };
  }

  /** Reads a method's signature, when the line starts one. */
  private addMethod(header: string, scope: string, methods: Map<string, IGeneratedMethod>): void {
    const [, receiver = '', name, signature = ''] = methodPattern.exec(header) ?? [];
    if (name === undefined) {
      return;
    }
    const end = findClosingBracket(signature);
    const resultText = signature.slice(end + 1).trim();
    const results = resultText.startsWith('(')
      ? splitGoList(resultText.slice(1, -1))
      : [resultText];
    methods.set(`${receiver}.${name}`, {
      name,
      scope,
      text: header.slice(0, -' {'.length),
      parameters: splitGoList(signature.slice(1, end)).map((entry) => this.readArgument(entry)),
      returns: results
        .filter((result) => result !== '')
        .map((result) => this.goTypeReaderService.readType(result.replace(/^\w+ /, ''))),
    });
  }

  /** Reads an argument, `name T`. Go has none a caller may leave out but a variadic one. */
  private readArgument(entry: string): IGeneratedMember {
    const separator = entry.indexOf(' ');
    const name = entry.slice(0, separator);
    const type = this.goTypeReaderService.readType(entry.slice(separator + 1));
    return { name, wireName: name, type, isOptional: entry.includes(' ...'), text: entry };
  }

  /** Reads the constants of a `const (…)` block, each typed by its literal, of its enum. */
  private readConstants(body: readonly string[]): IGeneratedMember[] {
    return body.flatMap((line) => {
      const [, name, typeName = '', value = ''] = constantPattern.exec(line) ?? [];
      if (name === undefined) {
        return [];
      }
      const literal = JSON.parse(value) as string | number | boolean;
      const type = {
        kind: GeneratedTypeKind.literal,
        text: value,
        name: null,
        literal,
        parts: [this.goTypeReaderService.readType(typeName)],
        members: [],
      };
      const text = `${name} ${typeName} = ${value}`;
      return [{ name, wireName: String(literal), type, isOptional: false, text }];
    });
  }
}

/** Groups a file's lines: each one at the margin, then the lines one tab under it. */
function groupBlocks(content: string): Array<[string, ...string[]]> {
  const blocks: Array<[string, ...string[]]> = [];
  for (const line of content.split('\n')) {
    if (/^\w/.test(line)) {
      blocks.push([line]);
    } else if (/^\t\w/.test(line)) {
      blocks.at(-1)?.push(line);
    }
  }
  return blocks;
}
