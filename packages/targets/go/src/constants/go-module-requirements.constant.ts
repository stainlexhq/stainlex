import type { IGoModuleRequirement } from '../interfaces/i-go-module-requirement.js';
import type { IGoModuleSum } from '../interfaces/i-go-module-sum.js';

/**
 * The modules a v2 SDK's fixed runtime imports, at the versions the reference SDK requires them:
 * `gjson` and `sjson` directly (`internal/apijson`, `option`), `match` and `pretty` through them
 * (H:go.mod@8dd4897; go-output-observed-v1, "Module and dependencies"). The offline seed pins the
 * same versions (`tools/seeds/go-modules.txt`).
 */
export const goModuleRequirements: readonly IGoModuleRequirement[] = [
  { path: 'github.com/tidwall/gjson', version: 'v1.18.0', isIndirect: false },
  { path: 'github.com/tidwall/sjson', version: 'v1.2.5', isIndirect: false },
  { path: 'github.com/tidwall/match', version: 'v1.1.1', isIndirect: true },
  { path: 'github.com/tidwall/pretty', version: 'v1.2.1', isIndirect: true },
];

/**
 * The `go.sum` of a v2 or v1 SDK: the ten lines the pinned reference SDK commits for these modules
 * (`H:go.sum@8dd4897`, the `tidwall` lines; `O:go.sum@f279718` carries the same). A requirement's own
 * version has both lines; the lower versions Go's module graph reads (`gjson` 1.14.2 through `sjson`,
 * `pretty` 1.2.0 through `gjson`) have only their `go.mod` line. Sorted by path, then version, as
 * `go mod tidy` writes it. Each hash was checked against `go mod download -json` (`Sum`, `GoModSum`)
 * on the seeded module cache (`tools/seeds/go-modules.txt`).
 */
export const goModuleSums: readonly IGoModuleSum[] = [
  {
    path: 'github.com/tidwall/gjson',
    version: 'v1.14.2',
    sourceHash: null,
    goModHash: 'h1:/wbyibRr2FHMks5tjHJ5F8dMZh3AcwJEMf5vlfC0lxk=',
  },
  {
    path: 'github.com/tidwall/gjson',
    version: 'v1.18.0',
    sourceHash: 'h1:FIDeeyB800efLX89e5a8Y0BNH+LOngJyGrIWxG2FKQY=',
    goModHash: 'h1:/wbyibRr2FHMks5tjHJ5F8dMZh3AcwJEMf5vlfC0lxk=',
  },
  {
    path: 'github.com/tidwall/match',
    version: 'v1.1.1',
    sourceHash: 'h1:+Ho715JplO36QYgwN9PGYNhgZvoUSc9X2c80KVTi+GA=',
    goModHash: 'h1:eRSPERbgtNPcGhD8UCthc6PmLEQXEWd3PRB5JTxsfmM=',
  },
  {
    path: 'github.com/tidwall/pretty',
    version: 'v1.2.0',
    sourceHash: null,
    goModHash: 'h1:ITEVvHYasfjBbM0u2Pg8T2nJnzm8xPwvNhhsoaGGjNU=',
  },
  {
    path: 'github.com/tidwall/pretty',
    version: 'v1.2.1',
    sourceHash: 'h1:qjsOFOWWQl+N3RsoF5/ssm1pHmJJwhjlSbZ51I6wMl4=',
    goModHash: 'h1:ITEVvHYasfjBbM0u2Pg8T2nJnzm8xPwvNhhsoaGGjNU=',
  },
  {
    path: 'github.com/tidwall/sjson',
    version: 'v1.2.5',
    sourceHash: 'h1:kLy8mja+1c9jlljvWTlSazM7cKDRfJuR/bOJhcY5NcY=',
    goModHash: 'h1:Fvgq9kS/6ociJEDnK0Fk1cpYF4FIW6ZF7LAe+6jwd28=',
  },
];
