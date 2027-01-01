import type { IF37Language } from './interfaces/i-f37-language.js';

/** The languages F37's acceptance lines run on, each with its custom code. */
export const f37Languages: readonly IF37Language[] = [
  {
    target: 'typescript',
    configKeys: 'package_name: acme',
    customFilePath: 'src/lib/greeting.ts',
    customFileText: [
      "import type { Account } from '../resources/accounts';",
      '',
      '/** Greets an account by name: custom code that no regeneration may touch. */',
      'export function greetAccount(account: Account): string {',
      "  return 'Hello, '.concat(account.name);",
      '}',
      '',
    ].join('\n'),
    accountPath: 'src/resources/accounts.ts',
    healthPath: 'src/resources/health.ts',
  },
  {
    target: 'python',
    configKeys: 'package_name: acme',
    customFilePath: 'src/acme/lib/greeting.py',
    customFileText: [
      'from ..types.account import Account',
      '',
      '',
      'def greet_account(account: Account) -> str:',
      '    """Greets an account by name: custom code that no regeneration may touch."""',
      '    return "Hello, " + account.name',
      '',
    ].join('\n'),
    accountPath: 'src/acme/types/account.py',
    healthPath: 'src/acme/resources/health.py',
  },
  {
    target: 'go',
    configKeys: 'package_name: acme, module_path: github.com/acme/acme-sdk',
    customFilePath: 'lib/greeting.go',
    customFileText: [
      'package lib',
      '',
      'import "github.com/acme/acme-sdk"',
      '',
      '// GreetAccount greets an account by name: custom code that no regeneration may touch.',
      'func GreetAccount(account acme.Account) string {',
      '\treturn "Hello, " + account.Name',
      '}',
      '',
    ].join('\n'),
    accountPath: 'account.go',
    healthPath: 'health.go',
  },
];
