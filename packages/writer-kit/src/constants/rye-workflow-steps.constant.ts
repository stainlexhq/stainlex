/** The version of Rye a generated workflow installs (`L .github/workflows/ci.yml:31@a345491`). */
const ryeVersion = '0.44.0';

/**
 * The workflow step that installs Rye with its published installer, in non-interactive mode
 * (`L .github/workflows/ci.yml:26-32@a345491`), for a Python SDK that is not on uv. It is in two workflows, `ci.yml`
 * (F34) and `detect-breaking-changes.yml` (F41), so it is declared once here.
 */
export const ryeInstallStepLines: readonly string[] = [
  '      - name: Install Rye',
  '        run: |',
  '          curl -sSf https://rye.astral.sh/get | bash',
  '          echo "$HOME/.rye/shims" >> $GITHUB_PATH',
  '        env:',
  `          RYE_VERSION: '${ryeVersion}'`,
  `          RYE_INSTALL_OPTION: '--yes'`,
];

/** The command that installs the dependencies of a Python SDK on Rye (`L .github/workflows/ci.yml:35@a345491`). */
export const ryeSyncCommand = 'rye sync --all-features';
