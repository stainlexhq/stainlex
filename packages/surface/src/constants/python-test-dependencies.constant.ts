/**
 * The packages the Python baseline tests import, which `diff --breaking` imports in the check
 * environment before any baseline check (M18 task 1354, design 3 §10.3): a missing one would
 * otherwise fail every test file that imports it. `pytest_asyncio` is the import name of
 * `pytest-asyncio`.
 */
export const pythonTestDependencies: readonly string[] = ['pytest', 'respx', 'pytest_asyncio'];

/**
 * The Python program that imports each package it is given and prints the name of each that does not
 * import, one per line.
 */
export const missingImportsProgram = [
  'import importlib, sys',
  'for name in sys.argv[1:]:',
  '    try:',
  '        importlib.import_module(name)',
  '    except ImportError:',
  '        print(name)',
].join('\n');
