import type { IGoModuleRequirement, IGoModuleSum } from '@stainlex/target-go/naming';

/**
 * The modules only the fixed runtime's own Go tests need, which no generated CLI has: what `go mod tidy`
 * adds to `cliModuleRequirements` when those tests are there.
 */
export const cliRuntimeTestRequirements: readonly IGoModuleRequirement[] = [
  { path: 'github.com/davecgh/go-spew', version: 'v1.1.1', isIndirect: true },
  { path: 'github.com/pmezard/go-difflib', version: 'v1.0.0', isIndirect: true },
  { path: 'github.com/stretchr/testify', version: 'v1.11.1', isIndirect: false },
  { path: 'gopkg.in/yaml.v3', version: 'v3.0.1', isIndirect: true },
];

/** The `go.sum` entries those tests add to `cliModuleSums`. */
export const cliRuntimeTestSums: readonly IGoModuleSum[] = [
  {
    path: 'gopkg.in/check.v1',
    version: 'v0.0.0-20161208181325-20d25e280405',
    sourceHash: 'h1:yhCVgyC4o1eVCa2tZl7eS0r+SDo693bJlVdllGtEeKM=',
    goModHash: 'h1:Co6ibVJAznAaIkqp8huTwlJQCZ016jof/cbN4VW5Yz0=',
  },
];
