import { toGoStringLiteral } from '@stainlex/target-go/naming';
import type { IOutputFile } from '@stainlex/writer-kit';

import {
  errorBodyExpressions,
  skipFlagParsingLines,
  toErrorFunctionLines,
  toRunFunctionLines,
  toSdkImportName,
} from '../constants/cli-entry-point.constant.js';
import { toImportLines } from '../constants/cli-go-source.constant.js';
import type { ICliWriteContext } from '../interfaces/i-cli-write-context.js';

/**
 * Writes the CLI's entry point, `cmd/<binary>/main.go`, and its version, `pkg/cmd/version.go` (F30, M10
 * task 805; design §3.6, appendix A.1, A.2 and A.27).
 *
 * @remarks
 * `main.go` needs these names of package `cmd`'s fixed runtime (task 799): `ValidateBaseURL`, and
 * `ShowJSON` with its `DisplayOptions`.
 */
export class CliEntryPointService {
  /**
   * Writes the entry point: it runs the root command, prints what failed to stderr and exits with 1, or
   * with the code the error carries.
   *
   * @param context - what the CLI is written from.
   * @returns `cmd/<binary>/main.go`.
   */
  buildMainFile({ header, identity, model, namingContext }: ICliWriteContext): IOutputFile {
    const { binaryName, modulePath, sdkModulePath, sdkPackageName } = identity;
    const sdkName = toSdkImportName(sdkPackageName);
    const baseUrlVariable = toGoStringLiteral(`${model.client.environmentVariablePrefix}_BASE_URL`);
    const lines = [
      'package main',
      '',
      'import (',
      '\t"bytes"',
      '\t"context"',
      '\t"errors"',
      '\t"fmt"',
      '\t"net/http"',
      '\t"os"',
      '',
      ...toImportLines([
        { name: null, path: `${modulePath}/pkg/cmd` },
        { name: sdkName, path: sdkModulePath },
        { name: null, path: 'github.com/tidwall/gjson' },
        { name: null, path: 'github.com/urfave/cli/v3' },
      ]),
      ')',
      '',
      'func main() {',
      '\tos.Exit(run(os.Args))',
      '}',
      '',
      ...toRunFunctionLines(baseUrlVariable),
      '',
      ...skipFlagParsingLines,
      '',
      ...toErrorFunctionLines(sdkName, errorBodyExpressions[namingContext.surface]),
    ];
    return { path: `cmd/${binaryName}/main.go`, content: `${header}${lines.join('\n')}\n` };
  }

  /**
   * Writes the CLI's own version (R-1), which the release bumps by its marker, as in the SDKs (F38).
   *
   * @param context - what the CLI is written from.
   * @returns `pkg/cmd/version.go`.
   */
  buildVersionFile({ header, identity }: ICliWriteContext): IOutputFile {
    const lines = [
      'package cmd',
      '',
      `// Version is the version of ${identity.binaryName}.`,
      `const Version = ${toGoStringLiteral(identity.version)} // x-release-please-version`,
    ];
    return { path: 'pkg/cmd/version.go', content: `${header}${lines.join('\n')}\n` };
  }
}
