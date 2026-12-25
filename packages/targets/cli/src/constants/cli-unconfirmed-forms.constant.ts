import type { IUnconfirmedForm } from '@stainlex/writer-kit';

/**
 * What the CLI writes in a form no pinned Stainless CLI shows (M10 appendix §B, U-1 to U-3, and U-12). The support
 * matrix lists them apart from what the CLI refuses.
 */
export const cliUnconfirmedForms: readonly IUnconfirmedForm[] = [
  { id: 'U-1', description: 'a `$client` method is a command at the root' },
  {
    id: 'U-2',
    description:
      '`default_format`, `default_json_get_format`, `default_error_format`, `cli.format` and `cli.filter` set defaults a flag overrides',
  },
  { id: 'U-3', description: 'a streaming method prints one event per line' },
  {
    id: 'U-12',
    description:
      'a parameter whose flag name is taken by another parameter, a flag of the command or a credential flag has its location before its name, as `--body-id`',
  },
];
