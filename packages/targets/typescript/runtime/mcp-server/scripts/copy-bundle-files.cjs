// Copies what the compiled server reads at run time and `tsc` does not emit into `dist`: the docs index
// (`src/docs-index.json`) and, when the package has them, the READMEs it searches (`readmes/`).
const { cpSync, existsSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');

cpSync(join(root, 'src', 'docs-index.json'), join(root, 'dist', 'docs-index.json'));
if (existsSync(join(root, 'readmes'))) {
  cpSync(join(root, 'readmes'), join(root, 'dist', 'readmes'), { recursive: true });
}
