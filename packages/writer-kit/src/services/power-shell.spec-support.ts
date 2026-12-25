import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** What a snippet's `Invoke-RestMethod` call was given, as PowerShell read it. */
export interface IPowerShellCall {
  /** `-Method`. */
  Method: string;
  /** `-Uri`. */
  Uri: string;
  /** `-ContentType`, or `null`. */
  ContentType: string | null;
  /** `-Headers`, by name; `null` for none. */
  Headers: Readonly<Record<string, string>> | null;
  /** `-Body`, or `null`. */
  Body: string | null;
  /** `-Form`, by name, a file as its path; `null` for none. */
  Form: Readonly<Record<string, string>> | null;
  /** `-InFile`, or `null`. */
  InFile: string | null;
}

/** What running a snippet did. */
export interface IPowerShellRun {
  /** The call it made. */
  call: IPowerShellCall;
  /** Whether it ran anything that made a file `canary` where it ran. */
  hasCanary: boolean;
}

/** PowerShell 7, then Windows PowerShell 5.1, the older of the two a reader may have. */
const executables: readonly string[] = ['pwsh', 'powershell'];

/** The PowerShell to run, or `undefined` on a machine with none. */
export const powerShell = executables.find(
  (name) => spawnSync(name, ['-NoProfile', '-Command', 'exit 0']).status === 0,
);

/** Stands in for the network: records the call, and gives a file by its path without reading it. */
const recorder = String.raw`
$ErrorActionPreference = 'Stop'
$variables = ConvertFrom-Json ([IO.File]::ReadAllText("$PSScriptRoot/environment.json"))
foreach ($variable in $variables.PSObject.Properties) {
  [Environment]::SetEnvironmentVariable($variable.Name, $variable.Value)
}
function Get-Item { param($LiteralPath) $LiteralPath }
function Invoke-RestMethod {
  param($Method, $Uri, $Headers, $ContentType, $Body, $Form, $InFile)
  $call = @{ Method = "$Method"; Uri = "$Uri"; Headers = $Headers; ContentType = $ContentType
    Body = $Body; Form = $Form; InFile = $InFile }
  $json = ConvertTo-Json -Depth 20 -InputObject $call
  [IO.File]::WriteAllText("$PSScriptRoot/call.json", $json)
}
`;

/** Prints each syntax error of the `.ps1` files where it runs, `file: message`. */
const parser = String.raw`
foreach ($file in [IO.Directory]::GetFiles((Get-Location).Path, '*.ps1')) {
  $tokens = $null; $errors = $null
  $null = [Management.Automation.Language.Parser]::ParseFile($file, [ref]$tokens, [ref]$errors)
  foreach ($e in $errors) { "$([IO.Path]::GetFileName($file)): $($e.Message)" }
}
`;

/**
 * Parses snippets with PowerShell's own parser, running none of them.
 *
 * @param snippets - the snippets.
 * @returns what PowerShell reports, `''` when every snippet parses.
 */
export function parsePowerShell(snippets: readonly string[]): string {
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-power-shell-'));
  try {
    for (const [index, snippet] of snippets.entries()) {
      writeFileSync(join(directory, `${String(index)}.ps1`), `\uFEFF${snippet}\n`);
    }
    const options = ['-NoProfile', '-NonInteractive', '-Command', parser];
    const result = spawnSync(powerShell ?? 'pwsh', options, { cwd: directory, encoding: 'utf8' });
    return `${result.stdout}${result.stderr}`.trim();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/**
 * Runs a snippet in PowerShell with `Invoke-RestMethod` replaced, and reads what it was called with.
 *
 * @param snippet - the snippet.
 * @param environment - the credential variables.
 * @returns the call, and whether the snippet ran anything that made a file `canary` where it ran.
 */
export function runPowerShell(
  snippet: string,
  environment: Readonly<Record<string, string>> = {},
): IPowerShellRun {
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-power-shell-'));
  try {
    const scriptPath = join(directory, 'snippet.ps1');
    const callPath = join(directory, 'call.json');
    // Windows PowerShell reads a script as UTF-8 only with a byte-order mark.
    writeFileSync(join(directory, 'environment.json'), JSON.stringify(environment));
    writeFileSync(scriptPath, `\uFEFF${recorder}\n${snippet}\n`);
    const result = spawnSync(
      powerShell ?? 'pwsh',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
      { cwd: directory, encoding: 'utf8' },
    );
    if (!existsSync(callPath)) {
      throw new Error(`the snippet did not run: ${result.stderr}\n${snippet}`);
    }
    return {
      call: JSON.parse(readFileSync(callPath, 'utf8')) as IPowerShellCall,
      hasCanary: existsSync(join(directory, 'canary')),
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
