import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when `stainlex docs` wrote the site but finds no Astro to serve it with (M20 task 1555).
 *
 * @remarks
 * Exit `1`. stainlex does not install the packages itself: this command never uses the network, and which
 * package manager the site uses is the user's choice on the first run.
 */
export class DocsSiteNotInstalledException extends DomainException {
  readonly code = 'docsSiteNotInstalled';

  readonly exitCode = 1;

  /**
   * @param sitePath - the site's folder.
   * @param advice - what to do before the install, such as listing the folder in its workspace; empty when nothing.
   */
  constructor(
    readonly sitePath: string,
    advice: string,
  ) {
    super(
      `The docs site was written to ${sitePath}, but its packages are not installed. ${advice === '' ? '' : `${advice} `}In that folder run \`npm install\`, \`pnpm install\` or \`yarn install\`, then run \`stainlex docs\` again.`,
    );
  }
}
